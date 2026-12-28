import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { bindingId } from './search.mjs'
import { denied, problem, publicCode } from './search-policy.js'

export const baseModel=model=>typeof model==='string' && /^(remote-[a-f0-9]{64})(?:--agent-effort-[a-zA-Z0-9_-]{1,64})?$/.exec(model)?.[1]

// Owner-only self-test. A short-lived ticket fixes the exact local agent,
// model, connection, grant and slot generation shown before confirmation.
// No free-form query, initiator impersonation or direct web provider call.
export function searchCheck(ctx,remote,snapshot,stop) {
  const tests=new AsyncLocalStorage(),tickets=new Map()
  let running=false
  function clear(session) {
    for (const [id,t] of tickets) if (!session || t.agent.session===session || t.until<=Date.now()) tickets.delete(id)
  }
  stop.addEventListener('abort',()=>clear(),{once:true})
  function validate(t) {
    const state=snapshot(),agent=ctx.get('agents')?.get(t.sessionId)
    const code=denied(state)
    if (code) throw problem(code)
    if (stop.aborted || !state.registered) throw problem('NO_WEB')
    if (state.selected!=='llm-tunnel-chatgpt') throw problem('NOT_PINNED')
    if (!remote.available() || t.epoch!==remote.epoch()) throw problem('OFFLINE')
    if (state.revision!==t.revision) throw problem('STALE')
    if (!agent || agent!==t.agent || agent.id!==t.sessionId || agent.session.header?.parentSession ||
        ['subagent','side'].includes(agent.session.header?.origin) || (agent.session.header?.delegationDepth??0)>0) throw problem('CHAT_REQUIRED')
    if (typeof agent.runMaintenance!=='function') throw problem('TOOL_UNAVAILABLE')
    if (agent.status!=='idle') throw problem('BUSY')
    const current=agent.model.current(),route=agent.session.requestContext?.()
    if (current?.provider!=='llm-remote' || current.model!==t.model || route?.provider!==current.provider || route.model!==t.model) throw problem('CHAT_REQUIRED')
    const row=remote.cachedAccount(baseModel(t.model))
    if (row?.provider!=='chatgpt-session' || row.search?.binding!==t.binding) throw problem('REVOKED')
  }
  async function prepare(input,signal) {
    const {sessionId,model,binding,revision}=input??{}
    if (typeof sessionId!=='string' || !sessionId || sessionId.length>256 || !baseModel(model) || !bindingId(binding)) throw problem('INVALID')
    const {testQuery}=await import('./search-tool.js')
    signal?.throwIfAborted()
    if (running) throw problem('BUSY')
    const agent=ctx.get('agents')?.get(sessionId)
    const ticket={agent,sessionId,model,binding,revision,epoch:remote.epoch(),until:Date.now()+60000}
    validate(ticket)
    clear(agent.session)
    if (tickets.size>=16) throw problem('BUSY')
    const token=randomUUID()
    tickets.set(token,ticket)
    return {token,slot:binding.slice(0,8),query:testQuery}
  }
  async function run(input,signal) {
    const token=input?.token,t=tickets.get(token)
    tickets.delete(token)
    if (!t || t.until<=Date.now() || input.confirmed!==true) throw problem('TEST_EXPIRED')
    if (running) throw problem('BUSY')
    running=true
    const combined=AbortSignal.any([signal,stop,AbortSignal.timeout(28000)].filter(Boolean))
    const started=Date.now()
    try {
      const {runSearchTool,testQuery}=await import('./search-tool.js')
      combined.throwIfAborted();validate(t)
      // Public status stays idle during maintenance. Claim it synchronously so
      // a new turn cannot race the already confirmed (possibly billed) call.
      let task
      try {
        task=t.agent.runMaintenance(async cancel=>{
          const signal=AbortSignal.any([combined,cancel])
          const attempt={...t,query:testQuery,callId:randomUUID(),open:true}
          try {
            signal.throwIfAborted();validate(t)
            await tests.run(attempt,()=>runSearchTool(ctx,t.agent,signal,attempt.callId))
            signal.throwIfAborted();validate(t)
            if (!attempt.proof) throw problem('UNCONFIRMED')
            return {...attempt.proof,ms:Date.now()-started}
          } catch(error) {
            throw problem(signal.aborted?publicCode(error,signal):attempt.error??publicCode(error,signal))
          } finally {attempt.open=false;attempt.agent=null}
        })
      } catch {throw problem('BUSY')}
      return await task
    } finally {running=false}
  }
  function enter(exec) {
    const test=tests.getStore()
    if (!test) return
    const queries=exec.arguments?.queries
    if (!test.open || test.entered || exec.name!=='web_search' || exec.agent!==test.agent || exec.callId!==test.callId ||
        !Array.isArray(queries) || queries.length!==1 || queries[0]!==test.query) throw problem('INVALID')
    validate(test);test.entered=true
    return test
  }
  return {prepare,run,enter,clear,validate}
}
