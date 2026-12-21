import { createHash } from 'node:crypto'

const CHAT = 'chatgpt-session'
const unavailable = () => new Error('Provider, account or model unavailable')
const text = (value, max = 256) => typeof value === 'string' && value.trim() !== '' &&
  value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
const slot = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
const configured = row => row?.configured === true && slot(row.id)

// Copy only public fields. Never expose the plugin response, adapter config,
// account issuer, model descriptions, badges, failure bodies or replay metadata.
function quotaInfo(card) {
  if (card?.status !== 'logged-in' || card.freshness === 'stale') return {}
  const result = {}
  if (text(card.planType, 64)) result.plan = card.planType
  const limits = []
  for (const w of Array.isArray(card.windows) ? card.windows : []) {
    if (!text(w?.id, 80) || !Number.isFinite(w.usedPercent) ||
        !Number.isSafeInteger(w.resetsAt) || w.resetsAt <= 0 || w.resetsAt > 8.64e15) continue
    const mins = w.windowDurationMins
    const duration = Number.isSafeInteger(mins) && mins > 0
      ? mins % 1440 === 0 ? `${mins / 1440}d` : mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`
      : undefined
    const label = duration && ['primary', 'secondary'].includes(w.id) ? duration : w.id
    limits.push({ label, remaining: Math.max(0, Math.min(100, 100 - w.usedPercent)), resetAt: w.resetsAt })
  }
  if (limits.length) result.limits = limits
  return result
}

async function publicModels(llm, provider) {
  const models = await llm.listModels(provider)
  return Promise.all(models.filter(m => m?.provider === provider && text(m.id, 512)).map(async m => {
    const result = { id: m.id, name: text(m.name) ? m.name : m.id }
    const info = await llm.resolveModelInfo(provider, m.id).catch(() => undefined)
    if (info?.provider !== provider || info.id !== m.id) return result
    const size = info.context?.contextWindow
    if (Number.isSafeInteger(size) && size > 0) result.context = { contextWindow: size }
    const reasoning = info.reasoning
    if (Array.isArray(reasoning?.efforts)) {
      const efforts = reasoning.efforts.filter(e => text(e?.id, 64))
        .map(e => ({ id: e.id, name: text(e.name) ? e.name : e.id }))
      if (efforts.length) {
        result.reasoning = { efforts }
        if (efforts.some(e => e.id === reasoning.defaultEffort)) result.reasoning.defaultEffort = reasoning.defaultEffort
      }
    }
    return result
  }))
}

export function createProviders(ctx, allowedProviders = []) {
  const { llm, connection } = ctx
  const allowed = new Set(Array.isArray(allowedProviders) ? allowedProviders : [])
  // The native Codex route uses ambient credentials, not an explicit ChatGPT slot.
  allowed.delete('openai-codex')
  allowed.delete('llm-remote') // never tunnel another tunnel
  const routes = () => llm.listProviders().filter(p => text(p?.id, 503) && (p.id === CHAT || allowed.has(p.id)))
  const handler = connection.createSharedFetchHandler('/api')
  // In-process only. Neither paths nor request bodies come from the remote peer.
  async function local(path, selection) {
    const request = new Request(`http://localhost/api/chatgpt-${path}`, selection && {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(selection),
    })
    const response = await handler.fetch(request, connection.browserPeer)
    if (!response.ok) throw unavailable()
    return response.json()
  }

  async function list({ id: provider, name }) {
    const models = await publicModels(llm, provider)
    if (!models.length) return []
    if (provider !== CHAT) return [{ id: `provider:${provider}`, provider, label: text(name) ? name : provider, models }]
    const { accounts } = await local('accounts')
    return Promise.all(accounts.filter(configured).map(async row => ({
      id: `chatgpt:${row.id}`, provider, label: text(row.label, 80) ? row.label : 'ChatGPT', models,
      ...await local(`quota?accountId=${encodeURIComponent(row.id)}`).then(quotaInfo, () => ({})),
    })))
  }

  // One private, deterministic binding per slot, not one storage row per turn.
  // No DSH session is created. Multi-account holds a lease during generation.
  // Coalesce first use so concurrent calls cannot race two select operations.
  const pending = new Map()
  async function bind(id) {
    const sessionId = 'tsnet_gateway_' + createHash('sha256').update(id).digest('hex')
    let snapshot = await local(`accounts?sessionId=${sessionId}`)
    const present = data => data.accounts.some(a => configured(a) && a.id === id)
    if (!present(snapshot)) throw unavailable()
    if (snapshot.sessionAccountId === null) {
      snapshot = await local('accounts', { action: 'select', sessionId, accountId: id })
    }
    if (snapshot.sessionAccountId !== id || !present(snapshot)) throw unavailable()
    return sessionId
  }
  function binding(id) {
    if (!pending.has(id)) pending.set(id, bind(id).finally(() => pending.delete(id)))
    return pending.get(id)
  }

  let loading
  return {
    async catalog() {
      // An absent or broken plugin should not suppress unrelated allowed routes.
      // Share concurrent quota lookups, but never cache a stale account list.
      loading ??= Promise.all(routes().map(route => list(route).catch(() => [])))
        .finally(() => { loading = undefined })
      return (await loading).flat()
    },
    async *stream(accountId, options) {
      const { model, signal, reasoningEffort, temperature, maxTokens, stop } = options
      signal?.throwIfAborted()
      const id = typeof accountId === 'string' && accountId.startsWith('chatgpt:') ? accountId.slice(8) : undefined
      const provider = routes().find(p => p.id === CHAT ? slot(id) : accountId === `provider:${p.id}`)?.id
      if (!provider || !text(model, 512) || !(await llm.isModelInCatalog(provider, model))) throw unavailable()
      const call = await llm.prepareCall({ provider, model, reasoningEffort, temperature, maxTokens, stop }, signal)
      if (call.config.provider !== provider || call.config.model !== model) throw unavailable()
      signal?.throwIfAborted()
      const sessionId = provider === CHAT ? await binding(id) : undefined
      signal?.throwIfAborted()
      const messages = options.messages.map(message => message.role === 'assistant' && message.source?.replayState !== undefined
        ? { ...message, source: { ...message.source, provider } } : message)
      yield* call.stream({ ...options, ...call.config, messages, sessionId, signal })
    },
  }
}
