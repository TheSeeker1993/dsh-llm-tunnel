import { AsyncLocalStorage } from 'node:async_hooks'
import { searchPolicy, denied, problem, publicCode } from './search-policy.js'
import { baseModel, searchCheck } from './search-check.js'
import { feature,issue,safeCode,bindingId,searchInput,searchOutput } from './search.mjs'

export const searchId='llm-tunnel-chatgpt'
const serviceIds=new Set([searchId,'deepseek-official','deepseek-search-api','model-aware-search','chatgpt-session-search','http','deepseek-fetch-api'])
const label=id=>serviceIds.has(id)?id:id?'other':'unknown'
export function installSearch(ctx,remote,bridge,table) {
  const calls=new AsyncLocalStorage(),stop=new AbortController(),pins=new WeakMap(),active=new WeakMap()
  const {get,expect,write}=searchPolicy(table)
  const owner=searchCheck(ctx,remote,snapshot,stop.signal)
  let policyLifetime=new AbortController()
  function invalidate() {
    owner.clear()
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
  function snapshot() {
    const form=webForm(),config=form?.value,policy=get()
    const connected=remote.available(),protocol=connected && bridge?.status().features?.includes(feature)?feature:null
    return {...policy,connected,protocol,registered:live,webRevision:form?.revision,selected:label(config?.searchProvider),fetch:label(config?.fetchProvider),last,
      support:!live?'NO_WEB':!connected?'OFFLINE':epoch===remote.epoch() && capability ? capability:'UNKNOWN'}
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
    if (busy) throw problem('BUSY')
    if (typeof value?.enabled!=='boolean') throw issue('INVALID')
    let revision=value.revision
    const check=()=>{
      signal?.throwIfAborted()
      if (stop.signal.aborted) throw problem('REVOKED')
      expect(revision)
    }
    busy=true
    try {
      check()
      if (value.enabled) {
        const channel=remote.epoch(),rows=await probe(signal)
        if (capability!=='OK') throw issue(capability)
        if (value.model!==undefined || value.binding!==undefined) {
          const model=baseModel(value.model)
          if (!model || !bindingId(value.binding) || !rows.some(r=>r.provider==='chatgpt-session' &&
              r.search?.binding===value.binding && r.models.some(m=>m.id===model))) throw problem('REVOKED')
        }
        // Only the explicit, confirmed profile-wide action may change DSH.
        // Never restore a previous (possibly paid) provider on disable/failure.
        if (value.pinWeb===true) {
          const form=webForm(), rev=value.webRevision
          if (!Number.isSafeInteger(rev) || rev!==form?.revision || !ctx.get('web')?.listProviders().fetch.some(p=>p.id==='http')) throw issue('INVALID')
          check()
          // Two independently durable stores. Stage a DENIAL first. If DSH
          // exits between writes, expose an incomplete setup, never a grant.
          revision=await write(false,true)
          invalidate();check()
          if (!live || channel!==remote.epoch()) throw problem('OFFLINE')
          try {await ctx.get('settings').update('web',{searchProvider:searchId,fetchProvider:'http'},rev)}
          catch {throw problem('PENDING')}
        }
        const config=settings()
        if (config?.searchProvider!==searchId || (value.pinWeb===true && config.fetchProvider!=='http')) throw problem('NOT_PINNED')
        if (!live || !remote.available() || channel!==remote.epoch()) throw problem('OFFLINE')
      }
      check()
      revision=await write(value.enabled)
      invalidate()
      const state=snapshot()
      if (state.revision!==revision || state.enabled!==value.enabled) throw problem('STORAGE_WRITE')
      if (value.enabled && state.selected!==searchId) throw problem('NOT_PINNED')
      if (value.enabled) refreshTools()
      return state
    } finally {busy=false}
  }
  function refreshTools() {
    // dsh-tool-web caches readiness for existing agents, including denials.
    try {ctx.emit?.('web/providers-changed')} catch { /* no repeat of the write */ }
  }
  // Synchronous session notices invalidate even an A → B → A switch. Do not
  // read the full session log, or let a sibling's selection cancel this call.
  function cancel(session) {
    owner.clear(session)
    for (const controller of active.get(session)??[]) controller.abort()
  }
  ctx.on('session/event',(session,event)=>{if (event.type==='model/selection') cancel(session)})
  ctx.on('session/disposed',cancel)
  ctx.on('settings/document-updated',ns=>{if(ns==='web') {invalidate();refreshTools()}})
  ctx.on('tools/execute',async (exec,next)=>{
    const test=owner.enter(exec)
    if (!['web_search','web_fetch'].includes(exec.name) || !exec.agent) return calls.run(null,next)
    const agent=exec.agent, route=agent.model.current(), request=agent.session.requestContext?.()
    // DSH auto-routes llm-remote to deepseek-search-api. The off switch is a
    // denial, not permission to delegate to that provider. Check both routes:
    // the model which issued the call may no longer be the selected model.
    if (route?.provider!=='llm-remote' && request?.provider!=='llm-remote') return calls.run(null,next)
    if (route?.provider!=='llm-remote' || request?.provider!=='llm-remote' || !route.model || route.model!==request.model) throw problem('NO_SLOT')
    const config=settings()
    const fetchOnly=exec.name==='web_fetch'
    const code=fetchOnly ? (config?.fetchProvider==='http'?null:'HTTP_REQUIRED') :
      denied(get()) || (!live?'NO_WEB':config?.searchProvider!==searchId?'NOT_PINNED':null)
    if (code) {
      last={stage:'policy',code,count:0,ms:0}
      if (fetchOnly) throw Error('REMOTE_FETCH_HTTP_REQUIRED: select direct HTTP in DSH. No paid fetch was sent.')
      throw problem(code)
    }
    const end=new AbortController(),session=agent.session
    const original=exec.signal
    exec.signal=AbortSignal.any([original,stop.signal,policyLifetime.signal,end.signal].filter(Boolean))
    const model=baseModel(route.model)
    const first=model && remote.cachedAccount(model)?.search?.binding
    const scope={agent,model,first,test,route:{...route},seq:session.seq,epoch:remote.epoch(),revision:get().revision,end,signal:exec.signal}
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
        const test=scope?.test
        if (test) {
          if (test.sent || !test.open || request.query!==test.query) throw issue('INVALID')
          test.sent=true
        }
        const check=()=>{
          combined.throwIfAborted()
          if (test) owner.validate(test)
          if (!live) throw issue('NO_WEB')
          const refusal=denied(get())
          if (refusal) throw problem(refusal)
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
        if (test && binding!==test.binding) throw issue('REVOKED')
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
        if (test) test.proof={completed:true,slot,count,truncated,urls:sources.slice(0,3).map(s=>s.url)}
        return {sources,truncated}
      } catch(e) {
        code=publicCode(e,combined)
        if (scope?.test) scope.test.error=code
        const error=problem(code)
        if (WebError) throw new WebError(`ChatGPT · LLM Tunnel: ${error.message}`,`GPT_SEARCH_${code}`)
        throw error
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
  return {snapshot,save,prepareTest:owner.prepare,runTest:owner.run,async inspect(signal){try {await probe(signal)} catch(e){capability=safeCode(e,signal);epoch=remote.epoch()} return snapshot()}}
}
