import { AsyncLocalStorage } from 'node:async_hooks'
import { provider } from './adapter.js'
import { chooseProfile, safeSelection } from './profiles.js'

const base = key => key?.split('--agent-effort-')[0]
const same = (a,b) => a?.provider===b?.provider && a?.model===b?.model
const matches = (a,b) => same(a,b) && a?.reasoningEffort===b?.reasoningEffort
const permits = (list,key) => list===undefined || list.some(r=>r.provider===provider && r.model===key)
const deny = () => { throw Error('Запуск отменён: проверьте аккаунт чата, разрешённые модели и уровень. Для другого аккаунта или дорогого режима нужно разовое назначение в чате.') }
const guidance = 'For independent subagent calls, stay on this chat’s account. Omit provider, model and reasoning_effort. Prefix the tool description with one task profile: [low] lookup, [medium] analysis, [high] implementation, [xhigh] architecture, [diagnostic] difficult debugging. The host chooses available Sol levels or Astra high for diagnostics. Never retry on another account. Only the user can authorize a one-time exception in the model picker.'

export function chatRouting(ctx,table,remote) {
  const calls=new AsyncLocalStorage(), grants=new Map()
  let writing=false, revision=0, lastExpiry=0
  const enabled=()=>table.get('autoAgents')!=='off'
  const live=id=>ctx.get('agents')?.get(id)
  const allowed=()=>ctx.get('subagentModelSelection')?.allowedRoutes()
  const current=id=>live(id)?.model.current()
  const validParent=(id,key)=>same(current(id),{provider,model:key})
  function unchanged(parent,seq) {
    // A → B → A between two polls must also invalidate the approval.
    const session=parent.session
    return session.seq>=seq && !session.snapshotEvents(seq).some(e=>e.type==='model/selection')
  }
  async function setEnabled(value) {
    if (writing || typeof value!=='boolean') deny()
    writing=true
    try {
      await table.put('autoAgents',value?'on':'off')
      revision++; grants.clear()
      return enabled()
    } finally { writing=false }
  }
  function ticket(id) {
    const grant=grants.get(id)
    if (!grant) return null
    const {value,epoch}=grant
    if (!enabled() || !remote.available() || epoch!==remote.epoch() || Date.now()>=value.expiresAt || !validParent(id,value.parentModel) ||
        grant.parent!==live(id) || !unchanged(grant.parent,grant.seq)) {
      grants.delete(id); return null
    }
    return value
  }
  async function issue({sessionId:id,parentModel,model,reasoningEffort,expiresAt},signal) {
    if (typeof id!=='string' || !id || id.length>512) deny()
    if (model===null) {
      if (!ticket(id) || ticket(id)?.expiresAt!==expiresAt) deny()
      grants.delete(id); return null
    }
    const epoch=remote.epoch(), stamp=revision
    if (!enabled() || !validParent(id,parentModel) || ticket(id)) deny()
    const parent=live(id), seq=parent.session.seq
    const {routes}=await remote.read(signal)
    const target=routes.get(model)
    if (routes.get(base(parentModel))?.upstream!=='chatgpt-session' || target?.upstream!=='chatgpt-session') deny()
    const reasoning=target.info.reasoning
    const effort=reasoningEffort
    if (!effort || !reasoning?.efforts.some(e=>e.id===effort)) deny()
    await ctx.llm.resolveCallConfig({provider,model,reasoningEffort:effort},signal)
    signal?.throwIfAborted()
    for (const key of grants.keys()) ticket(key)
    if (writing || stamp!==revision || !enabled() || !remote.available() || epoch!==remote.epoch() || !validParent(id,parentModel) ||
        parent!==live(id) || !unchanged(parent,seq) || !permits(allowed(),model) || grants.has(id) || grants.size>=128) deny()
    lastExpiry=Math.max(Date.now()+120000,lastExpiry+1)
    const value={sessionId:id,parentModel,model,reasoningEffort:effort,expiresAt:lastExpiry}
    grants.set(id,{value,epoch,parent,seq})
    return value
  }

  // Capture the validated native tool call, not free-form user or file text.
  // Do not edit its arguments or bypass the built-in preflight and limits.
  ctx.on('tools/execute',async (exec,next)=>{
    if (exec.name!=='subagent' || !enabled() || !exec.agent) return calls.run(null,next)
    const parent=exec.agent, route=parent.model.current()
    if (route?.provider!==provider) return calls.run(null,next)
    const args=exec.arguments
    const explicit=!!(args.provider || args.model || args.reasoning_effort)
    const profile=/^\s*\[(low|medium|high|xhigh|diagnostic)\]/i.exec(args.description)?.[1].toLowerCase() ?? 'high'
    const grant=ticket(parent.id)
    // Reserve synchronously so concurrent calls cannot race for one exception.
    if (grant) grants.delete(parent.id)
    const scope={parent,seq:parent.session.seq,route,explicit,profile,grant,epoch:remote.epoch(),revision,live:true,used:false}
    try { return await calls.run(scope,next) }
    finally { scope.live=false;scope.parent=null }
  })

  ctx.on('agent/created',async ({source,agent,signal})=>{
    const {session}=agent, h=session.header
    if (source!=='startup' || h.origin!=='subagent' || h.isSeeded || session.firstLiveSeq!==0) return
    const desc=session.ownEvents().find(e=>e.type==='subagent/descriptor')?.data
    if (desc?.provider!=='spawn' || desc.mode!=='continuable') return
    const parent=live(h.parentSession), scope=calls.getStore()
    const call=scope?.live && !scope.used && scope.parent?.id===h.parentSession ? scope : null
    if (call) {
      call.used=true
      if (parent!==call.parent || !same(parent.model.current(),call.route) || call.revision!==revision || (call.grant && call.epoch!==remote.epoch())) deny()
    }
    const route=parent?.model.current()
    if (!enabled() || route?.provider!==provider) return
    const initial=agent.model.current(), key=base(route.model), stamp=revision
    const {rows,routes}=await remote.ensure(key,signal)
    const epoch=remote.epoch()
    if (call?.grant && call.epoch!==epoch) deny()
    const entry=routes.get(key)
    if (!entry) deny()
    if (entry.upstream!=='chatgpt-session') return
    const row=rows.find(r=>r.id===entry.accountId)
    const grant=call?.grant
    let choice
    if (grant) {
      if (grant.parentModel!==route.model || grant.expiresAt<=Date.now() || routes.get(grant.model)?.upstream!=='chatgpt-session') deny()
      choice={provider,model:grant.model,reasoningEffort:grant.reasoningEffort}
    } else if (call && !call.explicit) {
      choice=chooseProfile(row,key,call.profile,allowed())
    } else {
      // Programmatic spawns (including workflow) have no tool marker. Never
      // give them a grant or silently redirect their chosen route.
      if (initial?.provider!==provider) deny()
      const model=row.models.find(m=>m.id===base(initial.model))
      const effort=initial.reasoningEffort ?? initial.model.split('--agent-effort-')[1] ?? model?.reasoning?.defaultEffort
      if (!safeSelection(model,effort)) deny()
      choice={...initial,reasoningEffort:effort}
    }
    if (!choice) deny()
    const resolved=await ctx.llm.resolveCallConfig(choice,signal)
    signal?.throwIfAborted()
    const inherited=!grant && !call?.explicit && same(choice,route)
    if (!matches(resolved,choice) || !matches(agent.model.current(),initial) || !same(parent.model.current(),route) ||
        epoch!==remote.epoch() || !remote.available() || stamp!==revision || !enabled() ||
        (grant && (grant.expiresAt<=Date.now() || !unchanged(parent,call.seq))) || (!inherited && !permits(allowed(),choice.model))) deny()
    agent.model.select(choice)
  })
  ctx.get('systemPrompt')?.section({name:'llm-remote-subagent-routing',order:510,interpolate:false,text:({session})=>{
    if (!session || !enabled()) return ''
    const route=current(session.id)
    return route?.provider===provider && remote.cachedRoute(base(route.model))?.upstream==='chatgpt-session' ? guidance : ''
  }})
  ctx.on('agent/disposed',({agent})=>{grants.delete(agent.id)})
  ctx.effect(()=>()=>{revision++;grants.clear();calls.disable()},'LLM remote: scoped delegation')
  return {enabled,setEnabled,ticket,issue}
}
