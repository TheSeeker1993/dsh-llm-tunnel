import { randomUUID } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { gatewaySearch } from './search.js'
import { bindingId } from './search.mjs'

function validProvider(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_@][a-zA-Z0-9_./:@-]{0,127}$/.test(id) &&
    id !== 'openai-codex' && id !== 'llm-remote'
}

function availableProviders(llm) {
  try {
    const ids = llm.listProviders().map(row => row?.id)
    return [...new Set(ids.filter(id => validProvider(id) && id !== 'chatgpt-session'))].sort()
  } catch {
    // The local provider directory is only a hint; keep the stop control available.
    return null
  }
}

// Retain the single-peer representation for existing profiles. For two or
// more peers, an older gateway reading only `peer` cannot grant any access.
function clientAddresses({peer,peers}) {
  if (peers !== undefined) {
    if ((peer !== '' && peer !== undefined) || !Array.isArray(peers)) throw new Error('badPeer')
    return peers
  }
  return peer === '' ? [] : [peer]
}

function peerSettings(config) {
  const peers = clientAddresses(config)
  if (peers.length > 8 || new Set(peers).size !== peers.length) throw new Error('badPeer')
  for (const address of peers) {
    if (typeof address !== 'string' || !isIPv4(address)) throw new Error('badPeer')
    const [first, second] = address.split('.').map(Number)
    if (first !== 100 || second < 64 || second > 127) throw new Error('badPeer')
  }
  return peers.length > 1 ? {peer:'',peers:[...peers]} : {peer:peers[0] ?? ''}
}

function parseSettings(config) {
  const { enabled, allowedProviders,searchEnabled=false,searchSlots=[] } = config
  if (typeof enabled !== 'boolean') throw new Error('invalid')
  const addresses = peerSettings(config)
  if (!Array.isArray(allowedProviders) || allowedProviders.length > 64 || !allowedProviders.every(validProvider)) {
    throw new Error('badProviders')
  }
  if (typeof searchEnabled!=='boolean'||!Array.isArray(searchSlots)||searchSlots.length>128 || !searchSlots.every(bindingId)) throw Error('invalid')
  return { enabled, ...addresses, allowedProviders: [...new Set(allowedProviders)].filter(id => id !== 'chatgpt-session'),
    ...(searchEnabled && {searchEnabled,searchSlots:[...new Set(searchSlots)]}) }
}

const diagnosticStages = new Set(['request', 'media', 'attachments', 'provider', 'delivery'])
const errorCodes = new Set([
  'CONTEXT_WINDOW_EXCEEDED', 'REQUEST_TOO_LARGE', 'IMAGE_LIMIT', 'INVALID_IMAGE', 'CONTENT_FILTER',
  'INVALID_REQUEST', 'INVALID_TOOL_ARGUMENTS', 'AUTH', 'RATE_LIMIT', 'QUOTA', 'SERVER', 'TRANSPORT',
  'STREAM_CLOSED', 'TIMEOUT', 'EMPTY_RESPONSE', 'UNKNOWN_MODEL', 'REMOTE_ROUTE',
  'REASONING_DEADLINE_EXCEEDED', 'MODE_CAPACITY', 'REMOTE_ATTACHMENT', 'GATEWAY_TIMEOUT', 'PI_AI_ERROR',
  'REMOTE_UNCLASSIFIED', 'GATEWAY_STREAM', 'CATALOG_NETWORK', 'CATALOG_TIMEOUT', 'CATALOG_THROTTLED', 'DISCOVERY_FAILED',
])
const unsigned = value => Number.isSafeInteger(value) && value >= 0
const timestamp = value => unsigned(value) && value <= 8.64e15

function diagnosticEvents(events, offload) {
  if (!Array.isArray(events)) return []
  const rows = []
  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    const { ref, time, stage, code, status, recoveredAt, partial, offloadImages, retryAfterMs } = event
    if (typeof ref !== 'string' || !/^[a-f0-9]{8}$/.test(ref) || !timestamp(time)) continue
    if (offload ? !unsigned(offloadImages) || offloadImages === 0 : ['ABORTED', 'IMAGE_OFFLOAD_REQUIRED'].includes(code)) continue
    const row = { ref, time, code: offload ? 'IMAGE_OFFLOAD_REQUIRED' : errorCodes.has(code) ? code : 'REMOTE_UNCLASSIFIED' }
    if (diagnosticStages.has(stage)) row.stage = stage
    for (const key of ['ms', 'messageCount', 'imageCount', 'requestBytes']) {
      if (unsigned(event[key])) row[key] = event[key]
    }
    if (Number.isInteger(status) && status >= 400 && status <= 599) row.status = status
    if (timestamp(recoveredAt) && recoveredAt>=time) row.recoveredAt = recoveredAt
    if (offload) row.offloadImages = offloadImages
    if (typeof partial === 'boolean') row.partial = partial
    if (unsigned(retryAfterMs)) row.retryAfterMs = retryAfterMs
    rows.push(row)
    if (rows.length === 32) break
  }
  return rows
}

function snapshot(bridge, peers) {
  if (!bridge) return { state: 'closed' }
  const { state, ip, message, url, active, queued, limit, diagnostics, restarts, restartAt, clients } = bridge.status()
  const status = { state, ip, message, active, queued, limit, restarts, restartAt }
  if (state==='connected' && Array.isArray(clients)) {
    status.clients = []
    for (const peer of peers) {
      const current = clients.find(c=>c?.peer===peer && unsigned(c.active))
      if (current) status.clients.push({peer,active:current.active})
    }
  }
  if (diagnostics) {
    const keys = ['failed', 'recovered', 'aborted', 'offloads']
    // Older bridges mixed cancellations and offloads into `failed`. The
    // truncated event history can't reconstruct the separate lifetime counts.
    const counters = keys.every(key => unsigned(diagnostics[key]))
      ? Object.fromEntries(keys.map(key => [key, diagnostics[key]])) : {}
    status.diagnostics = { completed: unsigned(diagnostics.completed) ? diagnostics.completed : 0,
      ...counters, errors: diagnosticEvents(diagnostics.errors, false),
      offloadEvents: diagnosticEvents(diagnostics.offloadEvents, true) }
  }
  if (state === 'login' && typeof url === 'string' && /^https:\/\/login\.tailscale\.com\//.test(url)) status.url = url
  return status
}

const respond = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

export function installSettings(ctx, config, start) {
  const settings = parseSettings({ enabled: false, peer: '', allowedProviders: [], ...config })
  const peers = clientAddresses(settings)
  const nonce = randomUUID()
  const search=gatewaySearch(ctx,settings)
  let bridge, saving = false
  if (settings.enabled) ctx.effect(() => {
    bridge = start(settings,search)
    return () => bridge.close()
  })

  // In DSH rc.4 exact fetch routes are owner-only and disposed by the registering context.
  ctx.connection.fetch.register({
    path: '/api/dsh-llm-gateway', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'GET') return respond({
        settings, nonce, status: snapshot(bridge, peers), availableProviders: availableProviders(ctx.llm),search:search.describe(),
      })
      if (request.headers.get('x-dsh-gateway') !== nonce) return respond({ error: 'stale' }, 409)
      if (request.headers.get('content-type') !== 'application/json') return respond({ error: 'invalid' }, 415)
      let next
      try {
        const body = await request.json()
        next = parseSettings(body)
        const addresses = clientAddresses(next)
        const added = addresses.filter(ip => !peers.includes(ip))
        if ((next.enabled || added.length) && addresses.includes(bridge?.status().ip)) throw Error('badPeer')
        // Never extend a saved authorization by just replaying the old form
        // with a larger address set. Confirmation fields are never persisted.
        const confirmed = (list,expected) => Array.isArray(list) && list.length===expected.length && expected.every((v,i)=>list[i]===v)
        if (added.length && (peers.length || addresses.length>1) && !confirmed(body.confirmPeers,added)) throw Error('confirmPeers')
        if (next.searchEnabled) {
          if (added.length && !confirmed(body.confirmSearch,next.searchSlots)) throw Error('confirmSearch')
          const known=search.describe()
          if (!known.supported || !next.searchSlots.length || next.searchSlots.some(k=>!known.slots.some(s=>s.binding===k && s.ready))) {
            // Stale search grants cannot prevent stopping or revoking a device.
            if (!settings.enabled || (next.enabled && (added.length || addresses.length>=peers.length))) throw Error('invalid')
            delete next.searchEnabled
            delete next.searchSlots
          }
        }
        if (peers.length && !addresses.length) {
          delete next.searchEnabled
          delete next.searchSlots
        }
      } catch (e) {
        return respond({ error: ['badPeer', 'badProviders', 'confirmPeers', 'confirmSearch'].includes(e.message) ? e.message : 'invalid' }, 400)
      }
      const entry = ctx.fiber.entry
      const editor = ctx.get('configEditor')
      if (!entry || !editor) return respond({ error: 'noEditor' }, 503)
      if (saving) return respond({ error: 'busy' }, 409)
      saving = true
      try {
        await editor.edit(entry, current => {
          const {searchEnabled,searchSlots,peers,...rest}=current
          return {...rest,...next}
        })
        return respond({ ok: true })
      } catch {
        return respond({ error: 'saveFailed' }, 500)
      } finally {
        saving = false
      }
    },
  })
}
