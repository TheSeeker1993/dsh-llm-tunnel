import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const CHAT = 'chatgpt-session'
const unavailable = () => Object.assign(new Error('Provider, account or model unavailable'),{code:'REMOTE_ROUTE'})
const text = (value, max = 256) => typeof value === 'string' && value.trim() !== '' &&
  value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
const slot = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
const configured = row => row?.configured === true && slot(row.id)
const hex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const variant = id => /^(gpt-.+)--ctx-(272|500|872)k$/.exec(id)
const gated = (model, effort) => effort === 'persistent' || effort === 'ultra' ||
  (effort === 'max' && model !== 'gpt-6.3-astra')

// Match the account gates in Multi-Account's mode-access.js. A public adapter
// descriptor alone never establishes eligibility for another account's modes.
function eligible(report, model, effort) {
  const match = variant(model), base = match?.[1] ?? model
  if (!match && !gated(base, effort)) return true
  if (report?.error || !Array.isArray(report?.models)) return false
  const rows = report.models.filter(row => row?.id === base)
  const row = rows[0]
  if (rows.length !== 1 || row.visibility !== 'list' || row.registration !== 'known') return false
  if (match && ![row.contextWindow, row.maxContextWindow].some(n => Number.isSafeInteger(n) && n >= Number(match[2]) * 1000)) return false
  if (!gated(base, effort)) return true
  const levels = row.reasoningLevels
  if (!Array.isArray(levels) || !levels.includes(effort)) return false
  if (effort === 'persistent') return base === 'gpt-6.3-astra'
  if (effort === 'ultra') return !base.endsWith('-luna') &&
    (levels.includes('max') || (['low', 'medium', 'high', 'xhigh'].includes(row.multiAgentReasoningEffort) && levels.includes(row.multiAgentReasoningEffort)))
  return true
}

function accountModels(models, report) {
  return models.filter(m => eligible(report, m.id)).map(m => {
    if (!m.reasoning) return m
    const { reasoning, ...result } = m
    const efforts = reasoning.efforts.filter(e => eligible(report, m.id, e.id))
    if (efforts.length) {
      result.reasoning = { efforts }
      if (efforts.some(e => e.id === reasoning.defaultEffort)) result.reasoning.defaultEffort = reasoning.defaultEffort
    }
    return result
  })
}

// The provider-wide static catalog is not proof of per-account availability.
// Publish only an intersection for independent agents. A temporarily failed
// lookup is distinct from a successful report with no available models.
function agentCatalog(models,report) {
  if (['CATALOG_AUTH_REJECTED','CATALOG_SIGNED_OUT','ACCOUNT_SIGNED_OUT','ACCOUNT_NOT_FOUND','CATALOG_ACCOUNT_CHANGED'].includes(report?.error)) return []
  if (report?.error || !Array.isArray(report?.models)) return null
  const result=[]
  for (const model of models) {
    if (model.id.includes('--ctx-') || !model.context?.contextWindow) continue
    const matches=report.models.filter(m=>m?.id===model.id)
    const [row]=matches
    if (matches.length!==1 || row.visibility!=='list' || !['known','registered'].includes(row.registration)) continue
    const offered=model.reasoning?.efforts??[]
    const efforts=offered.filter(e=>Array.isArray(row.reasoningLevels) && row.reasoningLevels.includes(e.id)).map(e=>e.id)
    if (!efforts.length && (offered.length || row.reasoningLevels?.length)) continue
    result.push({id:model.id,efforts})
  }
  return result
}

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

// Let each reader leave independently. Even a third-party provider which
// ignores cancellation must not keep the next connection on a stuck promise.
async function sharedRead(pool, key, signal, run) {
  signal?.throwIfAborted()
  let task = pool.get(key)
  if (!task) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(unavailable()), 40000)
    timeout.unref?.()
    const stopped = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {once:true}))
    task = {controller, readers:0}
    pool.set(key, task)
    task.promise = Promise.race([run(controller.signal), stopped]).finally(() => {
      clearTimeout(timeout)
      if (pool.get(key) === task) pool.delete(key)
    })
  }
  task.readers++
  let abort
  try {
    if (!signal) return await task.promise
    const stopped = new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, {once:true})
      if (signal.aborted) abort()
    })
    return await Promise.race([task.promise, stopped])
  } finally {
    if (abort) signal.removeEventListener('abort', abort)
    if (!--task.readers && pool.get(key) === task) {
      pool.delete(key)
      task.controller.abort()
    }
  }
}

async function publicModels(llm, provider, signal) {
  signal?.throwIfAborted()
  const models = await llm.listModels(provider)
  signal?.throwIfAborted()
  const resolvedModels = await Promise.all(models.filter(m => m?.provider === provider && text(m.id, 512)).map(async m => {
    const result = { id: m.id, name: text(m.name) ? m.name : m.id }
    const resolved = await llm.resolveModelInfo(provider, m.id, signal).catch(() => undefined)
    const info = resolved?.provider === provider && resolved.id === m.id ? resolved : undefined
    if (!info) return // an unresolved listing is not a usable exact route
    if (Array.isArray(info?.inputModalities)) result.inputModalities = info.inputModalities.filter(v => v === 'text' || v === 'image')
    const size = info.context?.contextWindow
    if (Number.isSafeInteger(size) && size > 0) result.context = { contextWindow: size }
    // Not the pi-ai capability maxTokens: only a configured request default.
    if (Number.isSafeInteger(info.defaultMaxTokens) && info.defaultMaxTokens > 0) result.defaultMaxTokens = info.defaultMaxTokens
    if (info.systemPromptUpdate === 'in-history') result.systemPromptUpdate = 'in-history'
    // Do not request two projections of deferred tool history. In particular
    // addition-only rebasing may discard earlier activation records.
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
  signal?.throwIfAborted()
  return resolvedModels.filter(Boolean)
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
  async function local(path, selection, csrf, signal) {
    signal?.throwIfAborted()
    const request = new Request(`http://localhost/api/chatgpt-${path}`, { signal, ...(selection && {
      method: 'POST', headers: { 'content-type': 'application/json', ...(csrf && { 'x-chatgpt-reset-csrf': csrf }) }, body: JSON.stringify(selection),
    }) })
    const response = await handler.fetch(request, connection.browserPeer)
    signal?.throwIfAborted()
    if (!response.ok) throw unavailable()
    return response.json()
  }

  const reportFor = (id, signal) => local(`catalog-report?accountId=${encodeURIComponent(id)}`, undefined, undefined, signal).catch(() => undefined)
  async function list({ id: provider, name }, signal) {
    if (provider !== CHAT) {
      const models = await publicModels(llm, provider, signal)
      return models.length ? [{ id: `provider:${provider}`, provider, label: text(name) ? name : provider, models }] : []
    }
    const { accounts } = await local('accounts', undefined, undefined, signal)
    const cards = await Promise.all(accounts.filter(configured).map(async row => {
      const quota = await local(`quota?accountId=${encodeURIComponent(row.id)}`, undefined, undefined, signal).then(quotaInfo, () => ({}))
      return { row, quota, report: await reportFor(row.id, signal) }
    }))
    // The local reporter registers additional routes while fetching the cards.
    const models = await publicModels(llm, provider, signal)
    if (!models.length) return []
    const registered = new Set(cards.flatMap(({ report }) => Array.isArray(report?.models)
      ? report.models.filter(m => m?.registration === 'registered').map(m => m.id) : []))
    return cards.map(({ row, quota, report }) => {
      const visible=accountModels(models.filter(m => !registered.has(m.id) || report?.models?.some(r => r?.id === m.id && r.registration === 'registered')), report)
      return {id:`chatgpt:${row.id}`,provider,label:text(row.label,80)?row.label:'ChatGPT',
        models:visible,agentCatalog:agentCatalog(visible,report),...quota}
    })
  }

  // Remote capabilities never carry the plugin's CSRF value, credit ID or nonce.
  // Each transition requires a new token and explicit intent, and burns the
  // previous token synchronously. A transport failure never retries a consume.
  // The trusted channel comes from the helper, not the confirmation payload.
  // Multi-Account has one confirmation per slot, so the lock stays global.
  const tickets = new Map(), resetting = new Set(), creditEpoch = new Map()
  function prune() {
    for (const [key, ticket] of tickets) if (ticket.until <= Date.now()) tickets.delete(key)
  }
  function issue(ticket) {
    if (tickets.size >= 4096 || ticket.until <= Date.now()) throw unavailable()
    const token = randomBytes(32).toString('hex')
    tickets.set(token, ticket)
    return token
  }
  function resetId(accountId) {
    const id = typeof accountId === 'string' && accountId.startsWith('chatgpt:') ? accountId.slice(8) : null
    if (!slot(id) || !routes().some(r => r.id === CHAT)) throw unavailable()
    return id
  }
  async function verifySlot(id) {
    const { accounts } = await local('accounts')
    if (!accounts.some(a => configured(a) && a.id === id)) throw unavailable()
  }
  async function resets(accountId, signal, channel) {
    if (channel !== undefined && !text(channel, 128)) throw unavailable()
    signal?.throwIfAborted()
    const id = resetId(accountId)
    if (resetting.has(id)) throw unavailable()
    const epoch = creditEpoch.get(id)
    await verifySlot(id)
    const view = await local(`resets?accountId=${encodeURIComponent(id)}`, undefined, undefined, signal)
    signal?.throwIfAborted()
    // A read started on another PC before consume must not mint a new
    // confirmation for an offer that was just withdrawn, even on timeout.
    if (resetting.has(id) || creditEpoch.get(id)!==epoch) throw unavailable()
    if (view?.accountId !== id || view.error || view.freshness !== 'fresh' || !hex64(view.csrfToken) ||
        !Number.isSafeInteger(view.availableCount) || view.availableCount < 0 || !Number.isSafeInteger(view.fetchedAt) ||
        !Array.isArray(view.credits) || view.credits.length > 1000) throw unavailable()
    prune()
    const available = view.credits.filter(c => c?.status === 'available' && c.resetType === 'codex_rate_limits' &&
      text(c.id, 512) && (c.expiresAt === null || (typeof c.expiresAt === 'string' && Date.parse(c.expiresAt) > Date.now())))
      .slice(0, view.availableCount)
    if (tickets.size + available.length > 4096) throw unavailable()
    const credits = available.map(c => ({ expiresAt: c.expiresAt, confirmation: issue({
      id, channel, stage: 0, creditId: c.id, csrf: view.csrfToken, until: Math.min(Date.now() + 120000, c.expiresAt ? Date.parse(c.expiresAt) : Infinity),
    }) }))
    return { accountId, availableCount: view.availableCount, credits, fetchedAt: view.fetchedAt }
  }
  async function reset(accountId, confirmation, signal, channel) {
    const id = resetId(accountId)
    const { token, action } = confirmation ?? {}
    prune()
    const item = hex64(token) && tickets.get(token)
    if (!item || item.channel !== channel || resetting.has(id) || item.id !== id ||
        !(action === ['begin','advance','consume'][item.stage] || (action === 'cancel' && item.stage > 0))) throw unavailable()
    if (action === 'begin' && [...tickets.values()].some(t => t.id === id && t.stage > 0)) throw unavailable()
    tickets.delete(token)
    resetting.add(id)
    try {
      await verifySlot(id)
      signal?.throwIfAborted()
      if (item.until <= Date.now()) throw unavailable()
      if (action === 'consume') {
        creditEpoch.set(id, Symbol())
        // A second picker may have listed the same credit. Even on an unknown
        // outcome discard its old offer, not just this channel's final token.
        for (const [other, ticket] of tickets) {
          if (ticket.id === id && ticket.creditId === item.creditId) tickets.delete(other)
        }
      }
      const result = await local('resets', { action, accountId: id, ...(item.stage ? {nonce:item.nonce} : {creditId:item.creditId}) }, item.csrf)
      if (action === 'consume') {
        const valid = result?.accountId === id && result.creditId === item.creditId &&
          ['reset','nothing_to_reset','no_credit','already_redeemed'].includes(result.outcome)
        return { accountId, outcome: valid ? result.outcome : 'unknown' }
      }
      if (result?.accountId !== id) throw unavailable()
      if (action === 'cancel') {
        if (result.aborted !== true) throw unavailable()
        return {accountId, aborted: true}
      }
      if (result.stage !== item.stage + 1 || !text(result.nonce, 512) || result.nonce === item.nonce ||
          result.credit?.id !== item.creditId || !Number.isSafeInteger(result.expiresAt)) throw unavailable()
      const until = Math.min(item.until, result.expiresAt, Date.now() + 60000)
      return { accountId, stage: result.stage, expiresAt: until,
        confirmation: issue({ ...item, stage: result.stage, nonce: result.nonce, until }) }
    } finally { resetting.delete(id) }
  }

  // One private, deterministic binding per client and slot. Persistent also isolates the
  // turn deadline per remote chat. Never use a peer-supplied session directly.
  // No DSH session is created. Multi-account holds a lease during generation.
  // Coalesce first use so concurrent calls cannot race two select operations.
  const pending = new Map()
  async function bind(id, sessionId, select, signal) {
    let snapshot = await local(`accounts?sessionId=${sessionId}`, undefined, undefined, signal)
    const present = data => data.accounts.some(a => configured(a) && a.id === id)
    if (!present(snapshot)) throw unavailable()
    if (snapshot.sessionAccountId === null && select) {
      snapshot = await local('accounts', { action: 'select', sessionId, accountId: id }, undefined, signal)
    }
    if (snapshot.sessionAccountId !== id || !present(snapshot)) throw unavailable()
    return sessionId
  }
  function binding(id, remoteChat, select, signal, peer) {
    if (remoteChat !== undefined && !hex64(remoteChat)) throw unavailable()
    if (peer !== undefined && !text(peer, 64)) throw unavailable()
    // Preserve direct in-process IDs. A transport peer retains its binding
    // across channel changes, without exposing its address to Multi-Account.
    const key = peer !== undefined ? JSON.stringify(['client', peer, id, remoteChat ?? null])
      : remoteChat === undefined ? id : JSON.stringify([id, remoteChat])
    const sessionId = 'tsnet_gateway_' + createHash('sha256').update(key).digest('hex')
    // A sessionless auxiliary request may verify an existing binding, never
    // initiate selection or join a concurrent first-use write.
    return sharedRead(pending, `${select}:${sessionId}`, signal, stop => bind(id, sessionId, select, stop))
  }

  async function resolveRoute(accountId, model, signal) {
    signal?.throwIfAborted()
    const id = typeof accountId === 'string' && accountId.startsWith('chatgpt:') ? accountId.slice(8) : undefined
    const provider = routes().find(p => p.id === CHAT ? slot(id) : accountId === `provider:${p.id}`)?.id
    if (!provider || !text(model, 512) || !(await llm.isModelInCatalog(provider, model))) throw unavailable()
    signal?.throwIfAborted()
    return { id, provider }
  }

  const loading = new Map()
  return {
    resets, reset,
    // Local ChatGPT children inherit via Multi-Account's parentSession. Never
    // call the gateway's synthetic binding API for a real local chat.
    async sessionSlot(sessionId) {
      if (!text(sessionId,512)) throw unavailable()
      const {accounts,sessionAccountId:id}=await local(`accounts?sessionId=${encodeURIComponent(sessionId)}`)
      if (id===null) return null
      if (!slot(id) || !accounts.some(a=>configured(a) && a.id===id)) throw unavailable()
      return id
    },
    async localProfiles(id,signal) {
      if (!slot(id)) throw unavailable()
      signal?.throwIfAborted()
      let report=await reportFor(id,signal)
      // The public report endpoint caches network failures for 10 seconds.
      // Retry the read only, never a generation or an account switch.
      if (['CATALOG_NETWORK','CATALOG_TIMEOUT'].includes(report?.error)) {
        await delay(11000,undefined,{signal})
        report=await reportFor(id,signal)
      }
      signal?.throwIfAborted()
      if (!report || report.error) throw Error('Не удалось проверить каталог ChatGPT на рабочем ПК. Повторите запуск после восстановления связи.')
      const visible=accountModels(await publicModels(llm,CHAT,signal),report)
      const confirmed=agentCatalog(visible,report)??[]
      return {id,provider:CHAT,routeProvider:CHAT,models:visible.map(m=>({
        id:m.id,originalId:m.id,reasoning:m.reasoning,context:m.context,
        agentEfforts:confirmed.find(item=>item.id===m.id)?.efforts??null,
      }))}
    },
    async validateMedia(accountId, model, signal) {
      const { id, provider } = await resolveRoute(accountId, model, signal)
      if (provider === CHAT) await verifySlot(id)
      const info = await llm.resolveModelInfo(provider, model, signal)
      signal?.throwIfAborted()
      if (info?.provider !== provider || info.id !== model ||
          !Array.isArray(info.inputModalities) || !info.inputModalities.includes('image')) throw unavailable()
    },
    async catalog(signal) {
      // An absent or broken plugin should not suppress unrelated allowed routes.
      // Share concurrent quota lookups, but never cache a stale account list.
      return sharedRead(loading, 'catalog', signal, async stop => {
        const result = await Promise.all(routes().map(route => list(route, stop).catch(() => [])))
        stop.throwIfAborted()
        return result.flat()
      })
    },
    async *stream(accountId, options, peer) {
      const { model, signal, reasoningEffort, temperature, maxTokens, stop } = options
      const { id, provider } = await resolveRoute(accountId, model, signal)
      const call = await llm.prepareCall({ provider, model, reasoningEffort, temperature, maxTokens, stop }, signal)
      if (call.config.provider !== provider || call.config.model !== model ||
          (reasoningEffort !== undefined && reasoningEffort !== call.config.reasoningEffort)) throw unavailable()
      if (options.messages.some(message => message.content?.some(block => block.type === 'image')) &&
          (!Array.isArray(call.inputModalities) || !call.inputModalities.includes('image'))) throw unavailable()
      signal?.throwIfAborted()
      const {hasSession, ...request} = options
      // Older clients omit the marker on ordinary conversation turns.
      const select = hasSession === true || (hasSession === undefined && options.purpose === undefined)
      const sessionId = provider === CHAT ? await binding(id, reasoningEffort === 'persistent' ? options.sessionId : undefined, select, signal, peer) : undefined
      signal?.throwIfAborted()
      const messages = options.messages.map(message => message.role === 'assistant' && message.source?.replayState !== undefined
        ? { ...message, source: { ...message.source, provider } } : message)
      yield* call.stream({ ...request, ...call.config, messages, sessionId, signal })
    },
  }
}
