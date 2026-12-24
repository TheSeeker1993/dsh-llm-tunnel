import { AsyncLocalStorage } from 'node:async_hooks'
import { agentModels, chooseProfile, guidance, selection, standardId, isFamily } from './profiles.js'

const base = key => key?.split('--agent-effort-')[0]
const same = (a,b) => a?.provider===b?.provider && a?.model===b?.model
const matches = (a,b) => same(a,b) && a?.reasoningEffort===b?.reasoningEffort
const deny = () => { throw Error('Запуск отменён: проверьте аккаунт чата, стандартную модель, уровень и разрешения субагентов DSH. Другой аккаунт или размер контекста не выбран.') }

// Read only the native tool's short description, never the task body, tool
// results, or the user's text. A precise request never silently downgrades.
function profileFor(text,models) {
  const tag=/^\s*\[([^\]]+)\]/.exec(text)?.[1]
  if (!tag) {
    if (/^\s*\[gpt-/i.test(text)) deny()
    return 'high'
  }
  if (/^(low|medium|high|xhigh|diagnostic)$/i.test(tag)) return tag.toLowerCase()
  const [model,effort,...extra]=tag.split(':')
  if (!/^gpt-/i.test(model) && !models.some(m=>m.originalId===model) && !/^(low|medium|high|xhigh|max|ultra|persistent)$/i.test(effort)) return 'high'
  if (!model || effort==='' || extra.length) deny()
  return {model,effort}
}

export function chatRouting(ctx,remote) {
  installRouting(ctx,{
    provider:'llm-remote',name:'llm-remote-subagent-routing',
    cached:(_,key)=>remote.cachedAccount(key),
    withAccount:remote.withAccount,
    async prepare(parent,key,signal) {
      if (!remote.available()) throw Object.assign(Error('Шлюз отключён. Субагент не запущен.'),{code:'REMOTE_OFFLINE'})
      const {rows,routes}=await remote.agentRead(signal,true)
      const epoch=remote.epoch(), entry=routes.get(key)
      if (!entry) deny()
      if (entry.upstream!=='chatgpt-session') return
      const row=rows.find(r=>r.id===entry.accountId)
      if (row?.agentCatalogPending) throw Object.assign(Error('Нет ответа каталога аккаунта. Это не означает, что модель недоступна.'),{code:'REMOTE_CATALOG'})
      return {row,
        confirm:()=>epoch===remote.epoch() && remote.available() ? remote.cachedAccount(key) : undefined}
    },
  })
}

export function installRouting(ctx,{provider,name,prepare,cached,coldHint='',withAccount}) {
  const calls=new AsyncLocalStorage()
  const live=id=>ctx.get('agents')?.get(id)
  const allowed=()=>ctx.get('subagentModelSelection')?.allowedRoutes()
  let disposed=false
  ctx.on('tools/execute',async (exec,next)=>{
    const discovery=exec.name==='list_subagent_models'
    if ((!discovery && exec.name!=='subagent') || !exec.agent) return calls.run(null,next)
    const parent=exec.agent, route=parent.model.current()
    if (route?.provider!==provider) {
      if (withAccount && exec.arguments?.provider===provider && (discovery || isFamily(exec.arguments.model))) deny()
      return calls.run(null,next)
    }
    const run=withAccount?()=>withAccount(base(route.model),exec.signal,discovery,next):next
    if (discovery) return calls.run(null,run)
    const args=exec.arguments
    const explicit=!!(args.provider || args.model || args.reasoning_effort)
    const scope={parent,route,seq:parent.session.seq,explicit,description:args.description,live:true,used:false}
    try { return await calls.run(scope,run) }
    finally { scope.live=false;scope.parent=null }
  })

  ctx.on('agent/created',async ({source,agent,signal})=>{
    const {session}=agent, h=session.header
    if (source!=='startup' || h.origin!=='subagent' || h.isSeeded || session.firstLiveSeq!==0) return
    const desc=session.ownEvents().find(e=>e.type==='subagent/descriptor')?.data
    if (desc?.provider!=='spawn' || desc.mode!=='continuable') return
    const parent=live(h.parentSession), call=calls.getStore()
    if (call) {
      if (!call.live || call.used || !parent || call.parent!==parent || !same(parent.model.current(),call.route)) deny()
      call.used=true
    }
    const route=parent?.model.current(), initial=agent.model.current()
    const alias=provider==='llm-remote' && initial?.provider===provider && isFamily(initial.model)
    if (route?.provider!==provider) {
      if (alias) deny()
      return
    }
    const key=base(route.model), seq=call?.seq??parent.session.seq
    const prepared=await prepare(parent,key,signal)
    if (!prepared) {
      if (alias) deny()
      return
    }
    const {row,confirm}=prepared
    const policy=allowed(), models=agentModels(row,key,policy)
    let choice
    if (call && !call.explicit) {
      choice=chooseProfile(row,key,profileFor(call.description,models),policy)
    } else {
      // Explicit native routes have already passed DSH's own checks. Verify
      // their account before looking up the standard ID, then check it too.
      if (initial?.provider!==provider) deny()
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
    if (!choice) deny()
    const resolved=await ctx.llm.resolveCallConfig(choice,signal)
    signal?.throwIfAborted()
    const fresh=await confirm(agent,signal)
    signal?.throwIfAborted()
    const currentPolicy=allowed(), chosen=models.find(m=>m.id===choice.model)
    const typeApproved=r=>r.provider===provider && r.model===chosen?.originalId
    if (policy?.some(typeApproved) && !currentPolicy?.some(typeApproved)) deny()
    const confirmed=agentModels(fresh,key,currentPolicy).find(m=>m.id===choice.model)
    if (disposed || !confirmed || confirmed.context?.contextWindow!==chosen?.context?.contextWindow || !matches(selection(confirmed,choice.reasoningEffort),choice) ||
        !matches(resolved,choice) || !matches(agent.model.current(),initial) || !same(parent.model.current(),route) ||
        parent!==live(h.parentSession) || fresh?.id!==row.id ||
        (seq!==undefined && parent.session.snapshotEvents(seq).some(e=>e.type==='model/selection'))) deny()
    agent.model.select(choice)
  })
  ctx.get('systemPrompt')?.section({name,order:510,interpolate:false,text:({session})=>{
    const parent=session && live(session.id), route=parent?.model.current()
    if (route?.provider!==provider) return ''
    const key=base(route.model), row=cached(parent,key)
    if (row?.provider!=='chatgpt-session') return coldHint
    try {const policy=allowed();return guidance(agentModels(row,key,policy),policy)} catch {return guidance([])}
  }})
  ctx.effect(()=>()=>{disposed=true;calls.disable()},name)
}
