import { setTimeout as delay } from 'node:timers/promises'

const messages={
  connection:'Шлюз не ответил на проверку связи. Генерация не отправлена. Проверьте подключение обоих ПК.',
  catalog:'Не удалось получить каталог моделей шлюза. Генерация не отправлена. Проверьте Multi-Account на рабочем ПК.',
  route:'В каталоге шлюза нет выбранного аккаунта, модели или варианта контекста. Проверьте их в меню удалённых моделей.',
  login:'Требуется вход в Tailscale на домашнем ПК. Откройте настройки LLM · Клиент.',
}
const codes={connection:'REMOTE_OFFLINE',catalog:'REMOTE_CATALOG',route:'REMOTE_ROUTE',login:'REMOTE_LOGIN'}
const trusted=new WeakSet()
export const isPreflightError=error=>trusted.has(error)
export function beforeSend(bridge,read,{LlmError,wait=ms=>ms,attempts,deadlineMs}={}) {
  const lifetime=new AbortController(), recovering=new Set()
  const confirmed=new Set()
  function failure(reason) {
    const code=codes[reason], message=messages[reason]
    const error=LlmError ? new LlmError(message,code) : Object.assign(Error(message),{code})
    trusted.add(error)
    return error
  }
  function snapshot() {
    const first=recovering.values().next().value
    return first ? {...first,waiting:recovering.size} : null
  }
  // The retry boundary ends BEFORE stream(), even when the previous channel
  // disappeared. Only an idempotent catalog request or a ping is retried.
  async function check(key,signal,probe=false,forAgent=false,requiredEffort) {
    // Keep an established chat alive substantially longer than an unknown
    // route. The bounded set stores keys only; it never authorizes a request.
    const established=confirmed.has(key)
    const max=attempts??(established?64:12), missLimit=established?max+1:6
    const timeout=AbortSignal.timeout(deadlineMs??(established?900000:180000))
    const stop=AbortSignal.any([lifetime.signal,timeout,...(signal?[signal]:[])])
    const entry={reason:'connection',attempt:0,max,nextAt:0}
    let misses=0
    try {
      for (;;) {
        signal?.throwIfAborted();lifetime.signal.throwIfAborted()
        const status=bridge?.status(), epoch=status?.epoch
        if (status?.state==='login') throw failure('login')
        const online=status?.state==='connected'
        entry.reason=online?'catalog':'connection'
        if (online) {
          try {
            const catalog=await read(stop,entry.attempt>0,true)
            if (bridge.status().epoch!==epoch || bridge.status().state!=='connected') entry.reason='connection'
            else if (!catalog.routes.has(key)) {
              entry.reason=catalog.routes.size?'route':'catalog'
              if (entry.reason==='route') misses++
            } else if ((forAgent || (requiredEffort && !catalog.routes.get(key).info.reasoning?.efforts.some(e=>e.id===requiredEffort))) &&
                       catalog.rows.find(row=>row.id===catalog.routes.get(key).accountId)?.agentCatalogPending) {
              // A temporary public-catalog failure hides gated efforts such as
              // Ultra. Do not silently downgrade an already prepared request.
              entry.reason='catalog'
            } else {
              entry.reason='connection'
              if (probe && bridge.status().features?.includes('ping') && !await bridge.ping(stop)) throw failure('connection')
              stop.throwIfAborted()
              if (bridge.status().epoch===epoch && bridge.status().state==='connected') {
                confirmed.delete(key);confirmed.add(key)
                if (confirmed.size>256) confirmed.delete(confirmed.values().next().value)
                return catalog
              }
            }
          } catch {
            signal?.throwIfAborted();lifetime.signal.throwIfAborted()
            if (bridge.status().state!=='connected') entry.reason='connection'
          }
        }
        entry.max=entry.reason==='route'?Math.min(max,entry.attempt+missLimit-misses):max
        if (!bridge || status.state==='closed' || timeout.aborted || entry.attempt>=max || misses>=missLimit) throw failure(entry.reason)
        const ms=wait(Math.min(15000,1000*2**entry.attempt))
        entry.attempt++;entry.nextAt=Date.now()+ms
        recovering.add(entry)
        try { await delay(ms,undefined,{signal:stop}) }
        catch { signal?.throwIfAborted();lifetime.signal.throwIfAborted();throw failure(entry.reason) }
        entry.nextAt=0
      }
    } finally { recovering.delete(entry) }
  }
  return {check,snapshot,close:()=>lifetime.abort()}
}
