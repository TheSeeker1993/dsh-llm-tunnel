import { createHash, randomUUID } from 'node:crypto'

const key='mixed-v1'
const valid=s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_./:@-]{0,127}$/.test(s)
const reserved=new Set(['llm-remote','chatgpt-session','openai-codex'])
const external=r=>valid(r?.provider) && !reserved.has(r.provider) && valid(r.model)
const same=(a,b)=>a?.provider===b?.provider && a?.model===b?.model
const onceOnly=r=>/deep[-_. ]?seek/i.test(`${r.provider}/${r.model}`)
const forbidden=()=>{throw Error('Запуск внешнего субагента запрещён. Проверьте явный выбор, разрешения DSH, доступность модели и подтверждение владельца.')}
const disabled=()=>({enabled:false,routes:[],revision:'initial'})
const marker=id=>'mixed-child:'+createHash('sha256').update(id).digest('hex')
const pair=r=>({provider:r.provider,model:r.model})

function parse(value) {
  if (typeof value?.enabled!=='boolean'|| !Array.isArray(value.routes) || value.routes.length>64) forbidden()
  const routes=[]
  for (const r of value.routes) {
    if (!external(r) || !['explicit','once'].includes(r.mode) || onceOnly(r) && r.mode!=='once' || routes.some(a=>same(a,r))) forbidden()
    routes.push({...pair(r),mode:r.mode})
  }
  return {enabled:value.enabled,routes}
}

export function mixedPolicy(ctx,table,remote) {
  let busy=false,closed=false,metadata=[]
  const grants=new WeakMap(), claimed=new WeakSet(),approvedCalls=new WeakMap()
  function get() {
    const raw=table.get(key)
    if (raw===undefined) return disabled()
    try {
      const value=JSON.parse(raw)
      if (typeof value.revision!=='string' || value.revision.length!==36) forbidden()
      return {...parse(value),revision:value.revision}
    } catch {return {...disabled(),revision:'invalid'}}
  }
  const allowed=()=>ctx.get('subagentModelSelection')?.allowedRoutes()??[]
  const registered=r=>ctx.llm.listProviders().some(p=>p.id===r.provider)
  const permitted=r=>external(r) && allowed().some(a=>same(a,r)) && registered(r)
  function rule(r) {
    const policy=get()
    return !closed && policy.enabled && permitted(r) && policy.routes.find(a=>same(a,r))
  }
  async function resolve(r,signal) {
    signal?.throwIfAborted()
    if (!permitted(r) || !await ctx.llm.isModelInCatalog(r.provider,r.model)) forbidden()
    const model=await ctx.llm.resolveModelInfo(r.provider,r.model,signal)
    signal?.throwIfAborted()
    if (!same(r,{provider:model.provider,model:model.id}) || !permitted(r)) forbidden()
    const efforts=(model.reasoning?.efforts??[]).filter(e=>valid(e.id) && !e.hidden).map(e=>e.id)
    return {...pair(r),efforts,onceOnly:onceOnly(r)}
  }
  function authorize(r) {
    if (!rule(r) || (r.reasoningEffort!==undefined && !valid(r.reasoningEffort))) forbidden()
  }
  async function catalog(signal,selected=false) {
    const list=allowed().filter(r=>external(r) && (!selected || rule(r))).slice(0,64)
    const result=[]
    for (let i=0;i<list.length;i+=4) {
      const batch=await Promise.allSettled(list.slice(i,i+4).map(r=>resolve(r,signal)))
      signal?.throwIfAborted()
      for (const item of batch) if (item.status==='fulfilled' && permitted(item.value) && (!selected || rule(item.value))) result.push(item.value)
    }
    metadata=result.map(item=>({...item,until:Date.now()+30000}))
    return result
  }
  async function save(value,signal) {
    if (busy || closed || value?.revision!==get().revision) forbidden()
    busy=true
    try {
      const policy=parse(value)
      const offered=[]
      if (policy.enabled) for (const r of policy.routes) offered.push(await resolve(r,signal))
      signal?.throwIfAborted()
      if (closed || value.revision!==get().revision || (policy.enabled && !policy.routes.every(permitted))) forbidden()
      await table.put(key,JSON.stringify({...policy,revision:randomUUID()}))
      metadata=offered.map(r=>({...r,until:Date.now()+30000}))
      return get()
    } finally {busy=false}
  }
  function guidance() {
    if (!get().enabled) return ''
    const lines=metadata.filter(r=>r.until>Date.now() && rule(r)).map(r=>`${r.provider}/${r.model}: ${r.efforts.join(', ')||'no effort'} (${rule(r).mode})`)
    return '\nThe account instructions above apply only to remote GPT workers. For other providers use list_subagent_models, then explicitly set provider and model on a new independent subagent. Do not fork or switch the parent. Never request DeepSeek unless the owner explicitly requests this particular task. A once-only route requires a separate owner decision, permits one model request and does not authorize web tools.\n'+lines.join('\n')
  }
  async function discover(exec,next) {
    const {provider,model}=exec.arguments
    if (provider==='llm-remote') return next()
    if (!get().enabled) return next()
    const revision=get().revision
    const rows=await catalog(exec.signal,true)
    const ok=r=>rows.some(a=>same(a,r)) && rule(r)
    if (provider && !rows.some(r=>r.provider===provider && (!model || model===r.model))) forbidden()
    const result=await next()
    if (get().revision!==revision) forbidden()
    if (result?.isError) return result
    const text=typeof result==='string'?result:result?.value
    if (typeof text!=='string') forbidden()
    if (model) {
      if (!ok({provider,model})) forbidden()
      return result
    }
    // Narrow the native response, never advertise a route DSH did not return.
    const value=text.split('\n').filter(line=>{
      const id=line.split(' — ')[0]
      if (!provider && id==='llm-remote') return true
      return rows.some(r=>ok(r) && (provider?`${r.provider}/${r.model}`:r.provider)===id)
    }).join('\n') || '(no approved models)'
    return typeof result==='string'?value:{...result,value,content:[{type:'text',text:value}]}
  }
  function check(scope,child) {
    const {parent,requested:r}=scope, current=child.model.current()
    const parentModel=parent?.model.current()
    if (closed || !scope.live || scope.signal?.aborted || !same(parentModel,scope.route) ||
      parentModel.reasoningEffort!==scope.route.reasoningEffort || ctx.get('agents')?.get(parent.id)!==parent ||
      remote.epoch()!==scope.epoch || !remote.available() || get().revision!==scope.revision ||
      !same(r,current) || r.reasoningEffort!==current.reasoningEffort || !rule(r) ||
      (scope.seq!==undefined && parent.session.snapshotEvents(scope.seq).some(e=>e.type==='model/selection'))) forbidden()
  }
  async function launch(scope,child,signal) {
    if (!scope?.explicit || !scope.requested || claimed.has(scope) || !scope.prompt || !scope.callId) forbidden()
    claimed.add(scope)
    const r=scope.requested, mode=rule(r)?.mode
    const verify=()=>{signal?.throwIfAborted();check(scope,child)}
    verify()
    const info=await resolve(r,signal);verify()
    if (r.reasoningEffort!==undefined && !info.efforts.includes(r.reasoningEffort)) forbidden()
    if (mode==='once') {
      const authority=ctx.get('approval')
      if (!authority?.request || !scope.signal || typeof scope.prompt!=='string' || scope.prompt.length>4000) forbidden()
      let used=approvedCalls.get(scope.parent)
      if (!used) approvedCalls.set(scope.parent,used=new Set())
      if (used.has(scope.callId) || used.size>=1024) forbidden()
      used.add(scope.callId)
      const summary=JSON.stringify([r.provider,r.model,r.reasoningEffort??'default',child.id,scope.prompt]).replace(/[\u202a-\u202e\u2066-\u2069]/g,'')
      const displayReason={ru:`Возможен расход. Один запрос этого агента без веб-поиска и загрузки страниц. Провайдер, модель, уровень, агент, задача: ${summary}`,
        en:`May incur charges. One model request for this agent only; no web search or fetch. Provider, model, effort, agent, task: ${summary}`,
        zh:`可能产生费用。仅限此智能体的一次模型请求，不含搜索或网页抓取。提供商、模型、强度、智能体、任务：${summary}`}
      const outcome=await authority.request({agent:scope.parent,toolName:'subagent',callId:scope.callId,reason:displayReason.en,displayReason,
        signal:signal?AbortSignal.any([signal,scope.signal]):scope.signal})
      if (outcome!=='allowed-once') forbidden()
      verify()
    }
    const config=await ctx.llm.resolveCallConfig(r,signal);verify()
    if (!same(config,r) || (r.reasoningEffort!==undefined && config.reasoningEffort!==r.reasoningEffort)) forbidden()
    const stamp=marker(child.id)
    if (table.get(stamp)!==undefined) forbidden()
    // This is a persistent denial marker, never a reusable approval. A
    // resumed once-only worker cannot acquire permission from its history.
    await table.put(stamp,mode);verify()
    await resolve(r,signal);verify()
    grants.set(child,{route:r,effort:config.reasoningEffort,mode,revision:scope.revision,turn:undefined,
      parent:scope.parent.id,parentRoute:scope.route,seq:scope.seq,epoch:scope.epoch,started:false})
  }
  function managed(agent) {
    return agent?.session?.header?.origin==='subagent' && table.get(marker(agent.id))
  }
  ctx.on('agent/request',async (event,next)=>{
    const mode=managed(event.agent)
    if (!mode) return next()
    const grant=grants.get(event.agent)
    if (!grant || grant.revision!==get().revision || rule(grant.route)?.mode!==mode) forbidden()
    if (mode==='once') {
      if (!Number.isInteger(event.turn)) forbidden()
      grant.turn??=event.turn
      if (event.turn!==grant.turn) forbidden()
    }
    const proposal=await next()
    if (!same(proposal,grant.route) || proposal.reasoningEffort!==grant.route.reasoningEffort) forbidden()
    const info=await resolve(grant.route,event.signal)
    if (grant.effort!==undefined && !info.efforts.includes(grant.effort)) forbidden()
    confirm(grant,event.agent)
    return proposal
  },{prepend:true})
  function confirm(grant,agent) {
    const current=agent.model.current()
    if (get().revision!==grant.revision || rule(grant.route)?.mode!==grant.mode || !same(grant.route,current) ||
        current.reasoningEffort!==grant.route.reasoningEffort) forbidden()
    if (!grant.started) {
      const parent=ctx.get('agents')?.get(grant.parent)
      if (!parent || !same(parent.model.current(),grant.parentRoute) || remote.epoch()!==grant.epoch || !remote.available() ||
          parent.session.snapshotEvents(grant.seq).some(e=>e.type==='model/selection')) forbidden()
    }
  }
  ctx.on('llm/stream',async function* (options,next) {
    const agent=options.sessionId && ctx.get('agents')?.get(options.sessionId)
    if (managed(agent)) {
      const grant=grants.get(agent)
      if (!grant || !same(grant.route,options) || grant.effort!==options.reasoningEffort ||
          grant.mode==='once' && (grant.started || options.purpose || grant.turn===undefined)) forbidden()
      confirm(grant,agent)
      grant.started=true
    }
    yield* next()
  },{prepend:true})
  ctx.on('tools/execute',(exec,next)=>{
    if (managed(exec.agent) && ['web_search','web_fetch','subagent','subagent_fork','workflow'].includes(exec.name)) forbidden()
    return next()
  },{prepend:true})
  ctx.effect(()=>()=>{closed=true;metadata=[]},'LLM remote: external agent policy')
  return {get,save,catalog,guidance,launch,discover,authorize}
}
