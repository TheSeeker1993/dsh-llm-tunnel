// Owns one helper, not its requests. Errors in individual RPCs are returned to
// their caller unchanged; only the helper's lifecycle can trigger a new start.
const OFFLINE = 'Нет связи с удалённым шлюзом. Запрос не повторён.'
const CHECK_MS = 1000, STABLE_MS = 60000, MAX_DELAY = 60000
let sequence = 0

// start() must return a bridge synchronously, or throw before spawning. A real
// bridge's exited promise resolves on the child process's close event, not on
// the request to terminate it. A synchronous close suffices for in-memory peers.
export function supervise(start) {
  let current, timer, restartAt, stopping, closed = false
  let epoch = ++sequence, restarts = 0, delay = CHECK_MS

  function schedule(fn, ms) {
    clearTimeout(timer)
    timer = setTimeout(fn, ms)
    timer.unref?.()
  }

  function retire() {
    clearTimeout(timer)
    const old = current
    current = undefined
    epoch = ++sequence
    if (!old) return
    // Do not infer termination from a timeout, kill signal or failed close.
    let result
    try { result = old.bridge.close() } catch (error) { result = Promise.reject(error) }
    if (old.bridge.exited) {
      Promise.resolve(result).catch(() => {})
      stopping = old.bridge.exited
    } else stopping = Promise.resolve(result)
    stopping.catch(() => {})
  }

  function fail(instance) {
    if (closed || current !== instance) return
    retire()
    restartAt = Date.now() + delay
    schedule(() => {
      const retry = () => {
        if (closed) return
        stopping = undefined
        restarts++
        launch()
      }
      if (stopping) stopping.then(retry, () => { if (!closed) restartAt = undefined })
      else retry()
    }, delay)
    delay = Math.min(MAX_DELAY, delay * 2)
  }

  function inspect(labelFor) {
    const instance = current
    if (!instance) return
    let snapshot
    try { snapshot = instance.bridge.status(labelFor) }
    catch (error) {
      // An optional UI label callback must not kill a healthy network helper.
      if (labelFor) throw error
    }
    if (!snapshot || snapshot.state === 'error' || snapshot.state === 'closed') {
      fail(instance)
      return
    }
    if (instance.innerEpoch !== snapshot.epoch) {
      instance.innerEpoch = snapshot.epoch
      epoch = ++sequence
    }
    if (snapshot.state === 'connected' || snapshot.state === 'ready') {
      instance.healthySince ??= Date.now()
      if (Date.now() - instance.healthySince >= STABLE_MS) delay = CHECK_MS
    } else instance.healthySince = undefined
    return snapshot
  }

  function monitor() {
    if (inspect()) schedule(monitor, CHECK_MS)
  }

  function launch() {
    restartAt = undefined
    let bridge
    try { bridge = start() } catch { fail(undefined); return }
    const instance = current = {bridge}
    epoch = ++sequence
    bridge.exited?.then(() => fail(instance), () => fail(instance))
    monitor()
  }

  async function rpc(method, args) {
    if (!current) throw Error(OFFLINE)
    return current.bridge[method](...args)
  }

  launch()
  return {
    status(labelFor) {
      const snapshot = inspect(labelFor)
      if (snapshot) return {...snapshot, epoch, restarts}
      return closed || restartAt === undefined
        ? {state:closed ? 'closed' : 'error', epoch, restarts}
        : {state:'restarting', restartAt, epoch, restarts}
    },
    close() {
      if (!closed) { closed = true; retire() }
      return stopping
    },
    catalog:signal => rpc('catalog', [signal]),
    ping:signal => rpc('ping', [signal]),
    search:(payload,signal,verify) => rpc('search', [payload,signal,verify]),
    reset:(account, confirmation, signal) => rpc('reset', [account, confirmation, signal]),
    resets:(account, signal) => rpc('resets', [account, signal]),
    refreshPolicy:() => current?.bridge.refreshPolicy(),
    stream(account, options) {
      // Async generators start lazily. Bind now so even an iterator first
      // consumed after recovery can never send an old request to a new helper.
      const owner = current
      const channel = owner?.bridge.status().epoch
      return (async function* () {
        if (!owner || owner !== current || owner.bridge.status().epoch !== channel) throw Error(OFFLINE)
        yield* owner.bridge.stream(account, options)
      })()
    },
  }
}
