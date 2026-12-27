import { AsyncLocalStorage } from 'node:async_hooks'
import { agentModels, chooseProfile, guidance, selection, standardId, isFamily } from './profiles.js'

const base = key => key?.split('--agent-effort-')[0]
const same = (a,b) => a?.provider===b?.provider && a?.model===b?.model
const matches = (a,b) => same(a,b) && a?.reasoningEffort===b?.reasoningEffort
const deny = () => { throw Error('Запуск отменён: проверьте аккаунт чата, стандартную модель, уровень и разрешения субагентов DSH. Другой аккаунт или размер контекста не выбран.') }

// Description profiles are model-facing choices, not host defaults. A
// disabled policy permits only the concrete parent pair. Even the parent
// needs an explicit grant when there is an enabled exact-route allowlist.
function approvedModels(row,key,policy,route) {
  const routes=policy??[route]
  return agentModels(row,key,routes).filter(m=>routes.some(r=>r.provider===m.provider &&
    (r.model===m.id || (m.originalId===r.model && isFamily(r.model) && Array.isArray(m.agentEfforts)))))
}

// Read only the native tool's short description, never the task body, tool
// results, or the user's text. A precise request never silently downgrades.
function profileFor(text,models) {
  const tag=/^\s*\[([^\]]+)\]/.exec(text)?.[1]
  if (!tag) {
    if (/^\s*\[gpt-/i.test(text)) deny()
    return
  }
  if (/^(low|medium|high|xhigh|diagnostic)$/i.test(tag)) return tag.toLowerCase()
  const [model,effort,...extra]=tag.split(':')
  if (!/^gpt-/i.test(model) && !models.some(m=>m.originalId===model) && !/^(low|medium|high|xhigh|max|ultra|persistent)$/i.test(effort)) return
  if (!model || effort==='' || extra.length) deny()
  return {model,effort}
}

export function chatRouting(ctx,remote,mixed) {
  installRouting(ctx,{
    provider:'llm-remote',name:'llm-remote-subagent-routing',
    cached:(_,key)=>remote.cachedAccount(key),
    withAccount:remote.withAccount,mixed,remoteEpoch:remote.epoch,
    async prepare(parent,key,signal) {
      if (!remote.available()) throw Object.assign(Error('Шлюз отключён. Субагент не запущен.'),{code:'REMOTE_OFFLINE'})
      const {rows,routes}=await remote.agentRead(signal,true)
      const epoch=remote.epoch(), entry=routes.get(key)
      if (!entry) deny()
      const row=rows.find(r=>r.id===entry.accountId)
      if (!row) deny()
      if (row?.agentCatalogPending) throw Object.assign(Error('Нет ответа каталога аккаунта. Это не означает, что модель недоступна.'),{code:'REMOTE_CATALOG'})
      return {row,
        confirm:()=>epoch===remote.epoch() && remote.available() ? remote.cachedAccount(key) : undefined}
    },
  })
}

export function installRouting(ctx,{provider,name,prepare,cached,coldHint='',withAccount,mixed,remoteEpoch}) {
  const calls=new AsyncLocalStorage()
  const live=id=>ctx.get('agents')?.get(id)
  const allowed=()=>ctx.get('subagentModelSelection')?.allowedRoutes()
  const defaultRoute=()=>ctx.get('subagentModelSelection')?.defaultRoute?.()
  let disposed=false
  ctx.on('tools/execute',async (exec,next)=>{
    const discovery=exec.name==='list_subagent_models'
    const fork=exec.name==='subagent_fork'
    if ((!discovery && !fork && exec.name!=='subagent') || !exec.agent) return calls.run(null,next)
    const parent=exec.agent, route=parent.model.current()
    if (route?.provider!==provider) {
      if (withAccount && exec.arguments?.provider===provider && (discovery || isFamily(exec.arguments.model))) deny()
      return calls.run(null,next)
    }
    const run=withAccount?()=>withAccount(base(route.model),exec.signal,discovery,next):next
    if (discovery) {
      if (mixed?.get().enabled && exec.arguments.provider!==provider) {
        const key=base(route.model)
        const row=cached(parent,key)??(await prepare(parent,key,exec.signal))?.row
        if (row?.provider==='chatgpt-session') return calls.run(null,()=>mixed.discover(exec,run))
      }
      return calls.run(null,run)
    }
    const args=exec.arguments
    const explicit=!!(args.provider || args.model || args.reasoning_effort)
    const scope={parent,route:{...route},seq:parent.session.seq,explicit,fork,description:args.description,live:true,used:false,
      selection:explicit?{provider:args.provider,model:args.model,reasoningEffort:args.reasoning_effort||undefined}:defaultRoute()}
    // History is never part of a mixed-provider grant. Refuse before a
    // provider's preflight or a fork can copy any of the parent's context.
    if (withAccount && explicit && fork && scope.selection.provider!==provider) deny()
    if (mixed && explicit && args.provider!==provider) {
      const key=base(route.model)
      const row=cached(parent,key)??(await prepare(parent,key,exec.signal))?.row
      if (row?.provider==='chatgpt-session') {
        const requested=scope.selection
        mixed.authorize(requested)
        Object.assign(scope,{requested,prompt:args.prompt,callId:exec.callId,signal:exec.signal,
          revision:mixed.get().revision,epoch:remoteEpoch()})
      }
    }
    try { return await calls.run(scope,run) }
    finally { scope.live=false;scope.parent=null;scope.prompt=undefined }
  })

  ctx.on('agent/created',async ({source,agent,signal})=>{
    const {session}=agent, h=session.header
    const call=calls.getStore()
    if (call?.requested && (source!=='startup' || h.origin!=='subagent')) deny()
    if (source!=='startup' || h.origin!=='subagent') return
    // A fork can already have inherited turn/start on the first step. Only
    // its OWN descriptor is authoritative. Never replay imported sessions.
    if (!call && (h.isSeeded || session.firstLiveSeq!==0)) return
    const desc=session.ownEvents().find(e=>e.type==='subagent/descriptor')?.data
    if (call && (desc?.provider!==(call.fork?'fork':'spawn') || desc.mode!=='continuable' ||
        !call.fork && (h.isSeeded || session.firstLiveSeq!==0))) deny()
    if (!call && (desc?.provider!=='spawn' || desc.mode!=='continuable')) return
    const parent=live(h.parentSession)
    if (call) {
      if (!call.live || call.used || !parent || call.parent!==parent || !matches(parent.model.current(),call.route)) deny()
      call.used=true
    }
    const route=parent?.model.current(), initial=agent.model.current()
    if (call?.explicit && (!same(initial,call.selection) ||
        call.selection.reasoningEffort!==undefined && initial.reasoningEffort!==call.selection.reasoningEffort)) deny()
    // Not every native tool instance enables model selection. A fork that
    // ignores the host default can legitimately inherit the exact parent.
    if (call && !call.explicit && !matches(initial,route) && !same(initial,call.selection)) deny()
    const alias=provider==='llm-remote' && initial?.provider===provider && isFamily(initial.model)
    if (route?.provider!==provider) {
      if (alias) deny()
      return
    }
    const key=base(route.model), seq=call?.seq??parent.session.seq
    const {row,confirm}=await prepare(parent,key,signal)
    if (call?.requested) {
      if (!mixed || !row || row.provider!=='chatgpt-session' || !same(initial,call.requested)) deny()
      await mixed.launch(call,agent,signal)
      const current=await confirm(agent,signal)
      if (disposed || current?.id!==row.id || !matches(agent.model.current(),initial) || !matches(parent.model.current(),route)) deny()
      return
    }
    if (initial?.provider!==provider) deny()
    const policy=allowed(), models=approvedModels(row,key,policy,route)
    const permitted=list=>!call?.explicit || (list===undefined ? same(route,initial) : list.some(r=>same(r,initial)))
    if (!permitted(policy)) deny()
    const profile=call && !call.fork && !call.selection && matches(route,initial) && row.provider==='chatgpt-session'
      ? profileFor(call.description,models) : undefined
    // Native concrete routes (including inherited window variants) are
    // addresses, not profile hints. Never normalize them to another model.
    if (call && !alias && profile===undefined) {
      const target=base(initial.model)
      const check=account=>{
        const model=account?.models.find(m=>m.id===target)
        if (!model || account.id!==row.id || account.provider!==row.provider) deny()
        if (row.provider!=='chatgpt-session') return model
        const standard=account.models.find(m=>m.originalId===standardId(model.originalId))
        const effort=initial.reasoningEffort??initial.model.split('--agent-effort-')[1]
        if (!standard || standard.agentEfforts===null || effort!==undefined &&
            (!model.reasoning?.efforts.some(e=>!e.hidden && e.id===effort) ||
             standard.agentEfforts && !standard.agentEfforts.includes(effort))) deny()
        return model
      }
      const targetModel=check(row)
      const resolved=await ctx.llm.resolveCallConfig(initial,signal)
      signal?.throwIfAborted()
      const fresh=check(await confirm(agent,signal))
      signal?.throwIfAborted()
      if (disposed || !permitted(allowed()) || !same(initial,resolved) ||
          initial.reasoningEffort!==undefined && resolved.reasoningEffort!==initial.reasoningEffort ||
          fresh.context?.contextWindow!==targetModel.context?.contextWindow ||
          !matches(agent.model.current(),initial) || !matches(parent.model.current(),route) ||
          parent!==live(h.parentSession) || parent.session.snapshotEvents(seq).some(e=>e.type==='model/selection') ||
          !call.explicit && !same(defaultRoute(),call.selection)) deny()
      return
    }
    let choice
    if (profile!==undefined) {
      choice=chooseProfile(row,key,profile,policy??[route])
    } else {
      // Explicit native routes have already passed DSH's own checks. Verify
      // their account before looking up the standard ID, then check it too.
      if (alias) {
        // The authorized type is metadata only. Resolve it solely through the
        // parent row and persist the account-bound choice before first use.
        if (!policy?.some(r=>same(r,initial))) deny()
        const target=models.find(m=>m.originalId===initial.model && Array.isArray(m.agentEfforts))
        choice=selection(target,initial.reasoningEffort)
      } else {
        const target=row?.models.find(m=>m.id===base(initial.model))
        if (!target) deny()
        const effort=initial.reasoningEffort??initial.model.split('--agent-effort-')[1]
        choice=selection(models.find(m=>m.originalId===standardId(target.originalId)),effort)
      }
    }
    if (!choice || !models.some(m=>m.id===choice.model)) deny()
    const resolved=await ctx.llm.resolveCallConfig(choice,signal)
    signal?.throwIfAborted()
    const fresh=await confirm(agent,signal)
    signal?.throwIfAborted()
    const currentPolicy=allowed(), chosen=models.find(m=>m.id===choice.model)
    const typeApproved=r=>r.provider===provider && r.model===chosen?.originalId
    if (!permitted(currentPolicy) || policy?.some(typeApproved) && !currentPolicy?.some(typeApproved) ||
        call && !call.explicit && !same(defaultRoute(),call.selection)) deny()
    const confirmed=approvedModels(fresh,key,currentPolicy,route).find(m=>m.id===choice.model)
    if (disposed || !confirmed || confirmed.context?.contextWindow!==chosen?.context?.contextWindow || !matches(selection(confirmed,choice.reasoningEffort),choice) ||
        !matches(resolved,choice) || !matches(agent.model.current(),initial) || !matches(parent.model.current(),route) ||
        parent!==live(h.parentSession) || fresh?.id!==row.id ||
        (seq!==undefined && parent.session.snapshotEvents(seq).some(e=>e.type==='model/selection'))) deny()
    agent.model.select(choice)
  })
  ctx.get('systemPrompt')?.section({name,order:510,interpolate:false,text:({session})=>{
    const parent=session && live(session.id), route=parent?.model.current()
    if (route?.provider!==provider) return ''
    const key=base(route.model), row=cached(parent,key)
    if (row?.provider!=='chatgpt-session') return coldHint
    try {
      const policy=allowed(),extra=mixed?.guidance()??''
      const priority=defaultRoute()
        ? 'A configured DSH child default overrides description profiles. Use a permitted explicit native provider/model pair for a different route. '
        : 'Without a native selection or a description profile, inherit the parent model, window and reasoning. Description profiles apply to spawn only. '
      return priority+(extra?'Remote GPT subagents only: ':'')+guidance(approvedModels(row,key,policy,route),policy)+extra
    } catch {return guidance([])}
  }})
  ctx.effect(()=>()=>{disposed=true;calls.disable()},name)
}
