import { createHash } from 'node:crypto'
import { isIPv4 } from 'node:net'

export const provider = 'llm-remote'

export const hasAttachments = messages => messages.some(m => m.content.some(block =>
  block.type === 'image' || block.type === 'file' || block.attachment != null))

export function validPeer(value) {
  if (value === '') return true
  if (typeof value !== 'string' || !isIPv4(value)) return false
  const [a, b] = value.split('.').map(Number)
  return a === 100 && b >= 64 && b < 128
}

function identity(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 512 || /[\x00-\x1f]/.test(value)) {
    throw new Error('Invalid gateway catalog field')
  }
  return value
}

// Persist the exact peer/account/model choice in DSH's session model route.
// A label change is harmless; a different peer or account cannot inherit a route.
export function catalogFor(peer, accounts) {
  const ids = new Set(), routes = new Map()
  const rows = accounts.map(account => {
    const id = identity(account.id), upstream = identity(account.provider), label = identity(account.label)
    if (ids.has(id)) throw new Error('Duplicate gateway account')
    ids.add(id)
    const models = account.models.map(model => {
      const original = identity(model.id), name = identity(model.name)
      const key = 'remote-' + createHash('sha256').update(JSON.stringify([peer, upstream, id, original])).digest('hex')
      if (routes.has(key)) throw new Error('Duplicate gateway model')
      const info = { id: key, provider, name: `${name} · ${label} (${upstream})`, inputModalities: ['text'] }
      if (Array.isArray(model.inputModalities) && model.inputModalities.includes('image')) info.inputModalities.push('image')
      if (model.context) {
        const { contextWindow } = model.context
        if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0) throw new Error('Invalid gateway context window')
        info.context = { contextWindow }
      }
      if (model.reasoning) {
        info.reasoning = { efforts: model.reasoning.efforts.map(e => ({ id: identity(e.id), name: identity(e.name) })) }
        if (model.reasoning.defaultEffort) info.reasoning.defaultEffort = identity(model.reasoning.defaultEffort)
      }
      routes.set(key, { info, upstream, original, accountId: id })
      return { id: key, originalId: original, name, reasoning: info.reasoning, context: info.context }
    })
    const limits = (account.limits ?? []).filter(l => Number.isFinite(l.remaining) && l.remaining >= 0 && l.remaining <= 100)
      .map(l => ({ label: identity(l.label), remaining: l.remaining, resetAt: Number.isFinite(l.resetAt) ? l.resetAt : undefined }))
    return { id, provider: upstream, label, plan: account.plan ? identity(account.plan) : undefined, models, limits }
  })
  return { rows, routes }
}

export function createRemote(LlmAdapter, bridge, peer, changed) {
  let cache, expires = 0, pending, disposed = false
  const available = () => !disposed && !!peer && bridge?.status().state === 'connected'
  function publish(next) {
    const before = cache?.rows ?? []
    cache = next
    const metadata = rows => JSON.stringify(rows.map(({ limits, ...row }) => row))
    if (!disposed && metadata(before) !== metadata(next?.rows ?? [])) changed()
  }
  async function fetchCatalog(signal) {
    try {
      const catalog = catalogFor(peer, await bridge.catalog(signal))
      signal?.throwIfAborted()
      if (!available()) throw new Error('Gateway is unavailable')
      expires = Date.now() + 15000
      publish(catalog)
      return catalog
    } catch (error) {
      if (!signal?.aborted) publish(undefined)
      throw error
    }
  }
  async function read(signal, force = false) {
    signal?.throwIfAborted()
    if (!available()) {
      publish(undefined)
      throw new Error('Remote LLM is not connected. Check Settings → LLM · Client.')
    }
    if (!force && cache && Date.now() < expires) return cache
    // Independent cancellation for signalled calls; coalesce bulk GUI discovery.
    if (signal) return fetchCatalog(signal)
    pending ??= fetchCatalog().finally(() => { pending = undefined })
    return pending
  }
  async function exact(route, key, signal) {
    if (route !== provider) throw new Error('Wrong remote provider')
    const entry = (await read(signal)).routes.get(key)
    if (!entry) throw new Error('Remote account or model unavailable. Select it again.')
    return entry
  }
  const adapter = new class extends LlmAdapter {
    providerInfo() { return { id: provider, name: 'LLM · Tailscale' } }
    async listModels() {
      try { return Array.from((await read()).routes.values(), entry => entry.info) }
      catch { return [] } // An offline gateway must not break other providers' pickers.
    }
    async resolveModel(route, key, signal) { return (await exact(route, key, signal)).info }
    async *stream(options) {
      options.signal?.throwIfAborted()
      const entry = await exact(options.provider, options.model, options.signal)
      if (hasAttachments(options.messages)) {
        if (!bridge.status().features?.includes('parts')) throw new Error('Для вложений обновите шлюз до 1.2.0 (attachments).')
        if (!entry.info.inputModalities.includes('image') && options.messages.some(m=>m.content.some(b=>b.type==='image'))) throw new Error('Эта модель не принимает изображения.')
      }
      options.signal?.throwIfAborted()
      if (!available()) throw new Error('Remote LLM disconnected')
      // DSH retains replay state across routes owned by one adapter. Never send
      // another account's opaque provider data to this one.
      const messages = options.messages.map(message => {
        if (message.role !== 'assistant' || !message.source) return message
        const { replayState, ...source } = message.source
        if (source.provider === provider && source.model === options.model) {
          return { ...message, source: { ...source, provider: entry.upstream, model: entry.original, replayState } }
        }
        return { ...message, source }
      })
      yield* bridge.stream(entry.accountId, { ...options, messages, provider: entry.upstream, model: entry.original })
    }
  }()
  return { adapter, read, available, close() { disposed = true; cache = undefined; return bridge?.close() } }
}
