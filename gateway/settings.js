import { randomUUID } from 'node:crypto'
import { isIPv4 } from 'node:net'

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

function parseSettings({ enabled, peer, allowedProviders }) {
  if (typeof enabled !== 'boolean') throw new Error('invalid')
  if (peer !== '') {
    if (typeof peer !== 'string' || !isIPv4(peer)) throw new Error('badPeer')
    const [first, second] = peer.split('.').map(Number)
    if (first !== 100 || second < 64 || second > 127) throw new Error('badPeer')
  }
  if (!Array.isArray(allowedProviders) || allowedProviders.length > 64 || !allowedProviders.every(validProvider)) {
    throw new Error('badProviders')
  }
  return { enabled, peer, allowedProviders: [...new Set(allowedProviders)].filter(id => id !== 'chatgpt-session') }
}

function snapshot(bridge) {
  if (!bridge) return { state: 'closed' }
  const { state, ip, message, url, active, queued, limit, diagnostics, restarts, restartAt } = bridge.status()
  const status = { state, ip, message, active, queued, limit, restarts, restartAt }
  if (diagnostics) status.diagnostics={completed:diagnostics.completed,failed:diagnostics.failed,
    errors:diagnostics.errors.slice(0,32).map(({ref,time,stage,ms,messageCount,imageCount,requestBytes,code,status})=>
      ({ref,time,stage,ms,messageCount,imageCount,requestBytes,code,status}))}
  if (state === 'login' && typeof url === 'string' && /^https:\/\/login\.tailscale\.com\//.test(url)) status.url = url
  return status
}

const respond = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

export function installSettings(ctx, config, start) {
  const settings = parseSettings({ enabled: false, peer: '', allowedProviders: [], ...config })
  const nonce = randomUUID()
  let bridge, saving = false
  if (settings.enabled) ctx.effect(() => {
    bridge = start(settings)
    return () => bridge.close()
  })

  // In DSH rc.4 exact fetch routes are owner-only and disposed by the registering context.
  ctx.connection.fetch.register({
    path: '/api/dsh-llm-gateway', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'GET') return respond({
        settings, nonce, status: snapshot(bridge), availableProviders: availableProviders(ctx.llm),
      })
      if (request.headers.get('x-dsh-gateway') !== nonce) return respond({ error: 'stale' }, 409)
      if (request.headers.get('content-type') !== 'application/json') return respond({ error: 'invalid' }, 415)
      let next
      try {
        next = parseSettings(await request.json())
      } catch (e) {
        return respond({ error: ['badPeer', 'badProviders'].includes(e.message) ? e.message : 'invalid' }, 400)
      }
      const entry = ctx.fiber.entry
      const editor = ctx.get('configEditor')
      if (!entry || !editor) return respond({ error: 'noEditor' }, 503)
      if (saving) return respond({ error: 'busy' }, 409)
      saving = true
      try {
        await editor.edit(entry, current => ({ ...current, ...next }))
        return respond({ ok: true })
      } catch {
        return respond({ error: 'saveFailed' }, 500)
      } finally {
        saving = false
      }
    },
  })
}
