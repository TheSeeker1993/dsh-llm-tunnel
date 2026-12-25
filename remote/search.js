import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { feature,issue,safeCode,bindingId,searchInput,searchOutput } from './search.mjs'

export const searchId='llm-tunnel-chatgpt'
const key='gpt-search-v1'
const serviceIds=new Set([searchId,'deepseek-official','deepseek-search-api','model-aware-search','chatgpt-session-search','http','deepseek-fetch-api'])
const label=id=>serviceIds.has(id)?id:id?'other':'unknown'
export function installSearch(ctx,remote,bridge,table) {
  const calls=new AsyncLocalStorage(),stop=new AbortController(),pins=new WeakMap()
  let live=false,busy=false,last,WebError,epoch,capability
  function settings() {
    try {return ctx.get('settings')?.describe({redactSecrets:true}).find(row=>row.ns==='web')?.value}
    catch {return undefined}
  }
  function get() {
    try {
      const saved=JSON.parse(table.get(key)??'null')
      if (typeof saved?.enabled==='boolean' && typeof saved.revision==='string') return {enabled:saved.enabled,revision:saved.revision}
    } catch { /* fail closed */ }
    return {enabled:false,revision:'initial'}
  }
  function snapshot() {
    const config=settings(),policy=get()
    return {...policy,registered:live,selected:label(config?.searchProvider),fetch:label(config?.fetchProvider),last,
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
        if (settings()?.searchProvider!==searchId) throw issue('NOT_PINNED')
      }
      signal?.throwIfAborted()
      if (stop.signal.aborted || value.revision!==get().revision) throw issue('REVOKED')
      await table.put(key,JSON.stringify({enabled:value.enabled,revision:randomUUID()}))
      return snapshot()
    } finally {busy=false}
  }
  ctx.on('tools/execute',async (exec,next)=>{
    if (exec.name!=='web_search' || !exec.agent) return calls.run(null,next)
    const agent=exec.agent, route=agent.model.current()
    // Do not leak remote searches to DSH's automatic provider if the owner
    // clears the pin but leaves this profile's tunnel search switch enabled.
    if (get().enabled && (route?.provider==='llm-remote' || agent.session.requestContext?.()?.provider==='llm-remote') &&
        (!live || settings()?.searchProvider!==searchId)) {
      const code=live?'NOT_PINNED':'NO_WEB'
      last={stage:'policy',code,count:0,ms:0}
      throw issue(code)
    }
    const end=new AbortController()
    const scope={agent,route:{...route},seq:agent.session.seq,epoch:remote.epoch(),revision:get().revision,end,signal:exec.signal}
    try {return await calls.run(scope,next)} finally {end.abort();scope.agent=null}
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
      const combined=AbortSignal.any([stop.signal,timeout,scope?.end.signal,scope?.signal,signal].filter(Boolean))
      let stage='policy',count=0,code='FAILED',slot
      try {
        const check=()=>{
          combined.throwIfAborted()
          if (!live) throw issue('NO_WEB')
          if (!get().enabled) throw issue('OFF')
          if (settings()?.searchProvider!==searchId) throw issue('NOT_PINNED')
          const agent=scope?.agent,route=agent?.model.current(),requestRoute=agent?.session.requestContext?.()
          if (!agent || ctx.get('agents')?.get(agent.id)!==agent || scope.route.provider!=='llm-remote' ||
              requestRoute?.provider!==scope.route.provider || requestRoute.model!==scope.route.model ||
              request?.llmProvider!=='llm-remote' || route?.provider!==scope.route.provider || route.model!==scope.route.model ||
              scope.revision!==get().revision || agent.session.snapshotEvents(scope.seq).some(e=>e.type==='model/selection')) throw issue('NO_SLOT')
          if (!remote.available() || remote.epoch()!==scope.epoch) throw issue('OFFLINE')
        }
        check();stage='catalog'
        const model=scope.route.model.split('--agent-effort-')[0]
        const first=remote.cachedAccount(model)?.search?.binding
        const rows=await probe(combined)
        check()
        if (capability==='OLD_GATEWAY') throw issue(capability)
        const row=rows.find(r=>r.provider==='chatgpt-session' && r.models.some(m=>m.id===model))
        if (!row) throw issue('NO_SLOT')
        if (!bindingId(row.search?.binding)) throw issue(row.search?.error??'NO_SLOT')
        const binding=row.search.binding
        const prior=pins.get(scope.agent)
        if (prior?.model===model && prior.binding!==binding) throw issue('REVOKED')
        slot=binding.slice(0,8)
        const verify=()=>{
          check()
          const current=remote.cachedAccount(model)
          if (current?.id!==row.id || current.search?.binding!==binding || first && first!==binding) throw issue('REVOKED')
        }
        verify();pins.set(scope.agent,{model,binding});stage='search'
        const budgetMs=28000-Math.max(0,Date.now()-start)
        if (budgetMs<1) throw issue('TIMEOUT')
        const payload=searchInput({account:row.id,binding,query:request.query,maxResults:request.maxResults??10,budgetMs})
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
      child.effect(()=>{live=true;return ()=>{live=false}},'LLM remote: search provider')
      child.web.registerSearchProvider(provider)
    } catch {live=false}
  })
  ctx.effect(()=>()=>{live=false;stop.abort();calls.disable()},'LLM remote: search scope')
  return {snapshot,save,async inspect(signal){try {await probe(signal)} catch(e){capability=safeCode(e,signal);epoch=remote.epoch()} return snapshot()}}
}
