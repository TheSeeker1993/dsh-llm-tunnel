import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { feature,issue,safeCode,bindingId,searchInput,searchOutput } from './search.mjs'

export const searchId='llm-tunnel-chatgpt'
const key='gpt-search-v1'
const serviceIds=new Set([searchId,'deepseek-official','deepseek-search-api','model-aware-search','chatgpt-session-search','http','deepseek-fetch-api'])
const label=id=>serviceIds.has(id)?id:id?'other':'unknown'
export function installSearch(ctx,remote,bridge,table) {
  const calls=new AsyncLocalStorage(),stop=new AbortController(),pins=new WeakMap(),active=new WeakMap()
  let policyLifetime=new AbortController()
  function invalidate() {
    const old=policyLifetime
    policyLifetime=new AbortController()
    old.abort()
  }
  let live=false,busy=false,last,WebError,epoch,capability
  function webForm() {
    try {return ctx.get('settings')?.describe({redactSecrets:true}).find(row=>row.ns==='web')}
    catch {return undefined}
  }
  const settings=()=>webForm()?.value
  function get() {
    try {
      const saved=JSON.parse(table.get(key)??'null')
      if (typeof saved?.enabled==='boolean' && typeof saved.revision==='string') return {enabled:saved.enabled,revision:saved.revision}
    } catch { /* fail closed */ }
    return {enabled:false,revision:'initial'}
  }
  function snapshot() {
    const form=webForm(),config=form?.value,policy=get()
    return {...policy,registered:live,webRevision:form?.revision,selected:label(config?.searchProvider),fetch:label(config?.fetchProvider),last,
      support:!live?'NO_WEB':!remote.available()?'OFFLINE':epoch===remote.epoch() && capability ? capability:'UNKNOWN'}
  }
  async function probe(signal) {
    if (!live || !remote.available()) throw issue(live?'OFFLINE':'NO_WEB')
    const before=remote.epoch()
    const {rows}=await remote.agentRead(signal,true)
    if (!remote.available() || before!==remote.epoch()) throw issue('OFFLINE')
    epoch=before
    const gpt=rows.filter(r=>r.provider==='chatgpt-session')
    capability=!bridge.status().features?.includes(feature)?'OLD_GATEWAY':
      gpt.some(r=>bindingId(r.search?.binding))?'OK':gpt[0]?.search?.error??'NO_SLOT'
    return rows
  }
  async function save(value,signal) {
    if (busy || typeof value?.enabled!=='boolean'||value.revision!==get().revision) throw issue('INVALID')
    busy=true
    try {
      if (value.enabled) {
        await probe(signal)
        if (capability!=='OK') throw issue(capability)
        // Only the explicit, confirmed profile-wide action may change DSH.
        // Never restore a previous (possibly paid) provider on disable/failure.
        if (value.pinWeb===true) {
          const form=webForm(), rev=value.webRevision
          if (!Number.isSafeInteger(rev) || rev!==form?.revision || !ctx.get('web')?.listProviders().fetch.some(p=>p.id==='http')) throw issue('INVALID')
          signal?.throwIfAborted()
          if (!live || stop.signal.aborted || value.revision!==get().revision) throw issue('REVOKED')
          await ctx.get('settings').update('web',{searchProvider:searchId,fetchProvider:'http'},rev)
        }
        const config=settings()
        if (config?.searchProvider!==searchId || (value.pinWeb===true && config.fetchProvider!=='http')) throw issue('NOT_PINNED')
      }
      signal?.throwIfAborted()
      if (stop.signal.aborted || value.revision!==get().revision) throw issue('REVOKED')
      await table.put(key,JSON.stringify({enabled:value.enabled,revision:randomUUID()}))
      invalidate()
      return snapshot()
    } finally {busy=false}
  }
  // Synchronous session notices invalidate even an A → B → A switch. Do not
  // read the full session log, or let a sibling's selection cancel this call.
  function cancel(session) {
    for (const controller of active.get(session)??[]) controller.abort()
  }
  ctx.on('session/event',(session,event)=>{if (event.type==='model/selection') cancel(session)})
  ctx.on('session/disposed',cancel)
  ctx.on('settings/document-updated',ns=>{if(ns==='web') invalidate()})
  ctx.on('tools/execute',async (exec,next)=>{
    if (!['web_search','web_fetch'].includes(exec.name) || !exec.agent) return calls.run(null,next)
    const agent=exec.agent, route=agent.model.current(), request=agent.session.requestContext?.()
    // DSH auto-routes llm-remote to deepseek-search-api. The off switch is a
    // denial, not permission to delegate to that provider. Check both routes:
    // the model which issued the call may no longer be the selected model.
    if (route?.provider!=='llm-remote' && request?.provider!=='llm-remote') return calls.run(null,next)
    if (route?.provider!=='llm-remote' || request?.provider!=='llm-remote' || !route.model || route.model!==request.model) throw issue('NO_SLOT')
    const config=settings()
    const fetchOnly=exec.name==='web_fetch'
    const code=fetchOnly ? (config?.fetchProvider==='http'?null:'HTTP_REQUIRED') :
      !get().enabled?'OFF':!live?'NO_WEB':config?.searchProvider!==searchId?'NOT_PINNED':null
    if (code) {
      last={stage:'policy',code,count:0,ms:0}
      if (fetchOnly) throw Error('REMOTE_FETCH_HTTP_REQUIRED: select direct HTTP in DSH. No paid fetch was sent.')
      throw issue(code)
    }
    const end=new AbortController(),session=agent.session
    const original=exec.signal
    exec.signal=AbortSignal.any([original,stop.signal,policyLifetime.signal,end.signal].filter(Boolean))
    const model=/^(remote-[a-f0-9]{64})(?:--agent-effort-[a-zA-Z0-9_-]{1,64})?$/.exec(route.model)?.[1]
    const first=model && remote.cachedAccount(model)?.search?.binding
    const scope={agent,model,first,route:{...route},seq:session.seq,epoch:remote.epoch(),revision:get().revision,end,signal:exec.signal}
    if (!active.has(session)) active.set(session,new Set())
    active.get(session).add(end)
    try {return await calls.run(fetchOnly?null:scope,next)} finally {exec.signal=original;active.get(session).delete(end);end.abort();scope.agent=null}
  })
  const provider={id:searchId,title:'ChatGPT · LLM Tunnel',description:{
    ru:'Только через разрешённый аккаунт удалённого чата. Возможен расход квоты ChatGPT. Нужен адаптер поиска по слоту.',
    en:'Only through the remote chat account. Consumes ChatGPT quota. Requires a slot search adapter.',
    zh:'仅使用当前远程会话授权账号，消耗 ChatGPT 配额。需要按账号搜索的适配器。'},
    // Keep diagnostics callable while pinned. Never qualify for automatic routing.
    available:()=>live && settings()?.searchProvider===searchId,
    ready:async()=>live && settings()?.searchProvider===searchId,
    async search(request,signal) {
      const scope=calls.getStore(),start=Date.now(),timeout=AbortSignal.timeout(28000)
      const combined=AbortSignal.any([stop.signal,policyLifetime.signal,timeout,scope?.end.signal,scope?.signal,signal].filter(Boolean))
      let stage='policy',count=0,code='FAILED',slot
      try {
        const check=()=>{
          combined.throwIfAborted()
          if (!live) throw issue('NO_WEB')
          if (!get().enabled) throw issue('OFF')
          if (settings()?.searchProvider!==searchId) throw issue('NOT_PINNED')
          const agent=scope?.agent,route=agent?.model.current(),requestRoute=agent?.session.requestContext?.()
          if (!agent || !scope.model || ctx.get('agents')?.get(agent.id)!==agent || scope.route.provider!=='llm-remote' ||
              requestRoute?.provider!==scope.route.provider || requestRoute.model!==scope.route.model ||
              request?.llmProvider!=='llm-remote' || route?.provider!==scope.route.provider || route.model!==scope.route.model ||
              scope.revision!==get().revision || (!agent.session.readEvents && agent.session.snapshotEvents(scope.seq).some(e=>e.type==='model/selection'))) throw issue('NO_SLOT')
          if (!remote.available() || remote.epoch()!==scope.epoch) throw issue('OFFLINE')
        }
        check();stage='catalog'
        const {model,first}=scope
        const rows=await probe(combined)
        check()
        if (capability==='OLD_GATEWAY') throw issue(capability)
        const row=rows.find(r=>r.provider==='chatgpt-session' && r.models.some(m=>m.id===model))
        if (!row) throw issue('NO_SLOT')
        if (!bindingId(row.search?.binding)) throw issue(row.search?.error??'NO_SLOT')
        const binding=row.search.binding
        // A model switch or a reconnect must not erase a slot's generation.
        // Keep only opaque per-slot pins, released with the live agent.
        const pinned=pins.get(scope.agent)??new Map()
        if (pinned.has(row.id) ? pinned.get(row.id)!==binding : pinned.size>=128) throw issue('REVOKED')
        slot=binding.slice(0,8)
        const verify=()=>{
          check()
          const current=remote.cachedAccount(model)
          if (current?.id!==row.id || current.search?.binding!==binding || first && first!==binding) throw issue('REVOKED')
        }
        verify();pinned.set(row.id,binding);pins.set(scope.agent,pinned);stage='search'
        const budgetMs=28000-Math.max(0,Date.now()-start)
        if (budgetMs<1) throw issue('TIMEOUT')
        const limit=request.maxResults??10
        if (!Number.isInteger(limit)) throw issue('INVALID')
        const payload=searchInput({account:row.id,binding,query:request.query,maxResults:Math.min(limit,10),budgetMs})
        const response=await bridge.search(payload,combined,verify)
        verify();stage='proof'
        const {sources,truncated}=searchOutput(response,payload.maxResults)
        count=sources.length;code='OK'
        return {sources,truncated}
      } catch(e) {
        code=safeCode(e,combined)
        if (WebError) throw new WebError(`ChatGPT · LLM Tunnel: ${code}`,`GPT_SEARCH_${code}`)
        throw issue(code)
      } finally {last={stage,code,slot,count,ms:Date.now()-start}}
    },
  }
  ctx.inject?.(['web'],async child=>{
    try {
      WebError=(await child.loader.import('@deepseek-ai/dsh-web')).WebError
      child.effect(()=>{live=true;return ()=>{live=false;invalidate()}},'LLM remote: search provider')
      child.web.registerSearchProvider(provider)
    } catch {live=false}
  })
  ctx.effect(()=>()=>{live=false;stop.abort();calls.disable()},'LLM remote: search scope')
  return {snapshot,save,async inspect(signal){try {await probe(signal)} catch(e){capability=safeCode(e,signal);epoch=remote.epoch()} return snapshot()}}
}
