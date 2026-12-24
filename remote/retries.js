// The DSH retry executor owns the timer, durable counter, cancellation and
// resampling of the failed model step. Never replay a stream or a tool here.
const provider = 'llm-remote'
const legacy = 'REMOTE_PROVIDER'
const transient = ['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'STREAM_CLOSED', 'TIMEOUT', 'TRANSPORT','CATALOG_NETWORK','CATALOG_TIMEOUT']
const nativeDefaults = ['EMPTY_RESPONSE', 'INVALID_TOOL_ARGUMENTS', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT']
const legacyDefaults = [...nativeDefaults, legacy, 'STREAM_CLOSED']
const transport = new Map([
  ['Нет связи с удалённым шлюзом. Запрос не повторён.', 'TRANSPORT'],
  ['Remote LLM is not connected. Check Settings → LLM · Client.', 'TRANSPORT'],
  ['Remote LLM disconnected', 'TRANSPORT'], ['Gateway is unavailable', 'TRANSPORT'],
  ['Шлюз занят. Повторите позже.', 'RATE_LIMIT'],
  ['Очередь туннеля заполнена. Запрос не отправлен.', 'RATE_LIMIT'],
  ['Истекло время ожидания в очереди туннеля. Запрос не отправлен.', 'TIMEOUT'],
  ['Превышено время ожидания ответа шлюза.', 'TIMEOUT'],
])

function eligible(failure) {
  const {code, status, message} = failure
  // Do not turn an unspecified error into a retry just because it has no HTTP
  // status. Pre-1.5 gateways gave all provider errors the same code.
  if (status !== undefined && ![408, 425, 429, 500, 502, 503, 504].includes(status)) return
  if (code === legacy) {
    if (!status || message === 'Генерация остановлена') return
    return status === 408 || status === 504 ? 'TIMEOUT' : status === 429 ? 'RATE_LIMIT' : 'SERVER'
  }
  if (code === 'UNKNOWN') return transport.get(message)
  if (transient.includes(code)) return code
}

function matches(p, count, initial, max, jitter, codes) {
  return p?.mode === 'normal' && p.maxRetries === count && p.initialDelayMs === initial &&
    p.maxDelayMs === max && p.jitterRatio === jitter && p.retryableCodes?.length === codes.length &&
    codes.every(code => p.retryableCodes.includes(code))
}

// The legacy @local/remote-retry 1.0.0 hook checks for REMOTE_PROVIDER as
// its opt-out marker. Use that marker ONLY after the failure was classified
// and normalized, never on a registered adapter or an unknown failure.
const retryableCodes = Object.freeze([...transient, legacy])
function policyFor(count) {
  // DSH applies symmetric jitter before the final 30 s ceiling: 2–3 s,
  // 4–6 s, 8–12 s, 16–24 s, then 24–30 s unless Retry-After takes precedence.
  return Object.freeze({mode:'normal', maxRetries:count, retryableCodes,
    initialDelayMs:2500, maxDelayMs:30000, jitterRatio:0.2})
}

export function installRetries(ctx, readPolicy = () => ({})) {
  // Changing the policy changes DSH's durable counter key. Keep it stable
  // throughout one step, even if the user edits preferences during backoff.
  const steps = new WeakMap()
  return ctx.on('agent/request-error', async (event, next) => {
    const {agent, turn, step, failure, retryPolicy:original, signal} = event
    if (event.provider !== provider || signal.aborted || original?.mode !== 'normal') return next()
    // Both hooks use prepend. If the legacy hook ran first, its temporary
    // policy replaces the native default for the duration of this call.
    const native = matches(original, 5, 500, 10000, 0.1, nativeDefaults)
    const wrapped = matches(original, 10, 2000, 30000, 0, legacyDefaults)
    if (!native && !wrapped && original.maxRetries !== 0) return next()
    const configured = readPolicy()?.retries ?? 10
    const count = Number.isInteger(configured) && configured >= 0 && configured <= 10 ? configured : 0
    const code = eligible(failure)
    const prior = steps.get(agent)
    const policy = prior && prior.turn === turn && prior.step === step ? prior.policy : policyFor(count)
    if (agent && prior?.policy !== policy) steps.set(agent, {turn, step, policy})
    // An absent policy tells both executors to delegate. This preserves other
    // recoveries such as context compaction without retrying the same input.
    event.retryPolicy = code && count && original.maxRetries ? policy : undefined
    if (event.retryPolicy && code !== failure.code) event.failure = {...failure, code}
    try { return await next() }
    finally { event.retryPolicy = original; event.failure = failure }
  }, {prepend:true})
}
