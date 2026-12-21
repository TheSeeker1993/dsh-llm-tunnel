import { randomBytes } from 'node:crypto'
import { createRemote, hasAttachments, provider, validPeer } from './adapter.js'

export const name = 'dsh-llm-remote'
export const inject = ['loader', 'connection', 'llm']

export async function* remoteOnly(options, next) {
  if (options.provider === provider) {
    // DSH projects file/image blocks to text before adapter dispatch. Reject
    // the original blocks here, before local file paths can cross the bridge.
    if (!hasAttachments(options.messages)) return yield* next()
    yield { type: 'finish', reason: { kind: 'error', failure: { code: 'REMOTE_ATTACHMENT',
      message: 'В истории чата есть вложения. Для удалённой модели начните чат без вложений.' } } }
    return
  }
  yield { type: 'finish', reason: { kind: 'error', failure: { code: 'REMOTE_ONLY',
    message: 'Включён режим «Только удалённые модели». Выберите удалённую модель под полем ввода или выключите туннель в настройках «LLM · Клиент».' } } }
}

function loginUrl(raw) {
  try {
    const url = new URL(raw)
    if (url.origin === 'https://login.tailscale.com' && !url.username && !url.password) return url.href
  } catch { /* No login pending. */ }
}

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

// Exact Connection Fetch routes are served to the authenticated DSH owner.
// A per-activation nonce also rejects stale settings tabs and cross-site forms.
export function settingsRoute(ctx, config, bridge, remote) {
  const nonce = randomBytes(32).toString('hex')
  const entry = ctx.fiber.entry
  return {
    path: '/api/dsh-llm-remote', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'POST') {
        if (request.headers.get('x-llm-remote') !== nonce || request.headers.get('content-type') !== 'application/json') {
          return json({ error: 'reload' }, 403)
        }
        const body = await request.json().catch(() => null)
        if (typeof body?.enabled !== 'boolean' || !validPeer(body.peer)) return json({ error: 'invalid' }, 400)
        const editor = ctx.get('configEditor')
        if (!entry || !editor) return json({ error: 'saveFailed' }, 409)
        try {
          await editor.edit(entry, current => ({ ...current, enabled: body.enabled, peer: body.peer }))
          return json({ ok: true })
        } catch { return json({ error: 'saveFailed' }, 409) }
      }
      const query = new URL(request.url).searchParams
      let accounts, catalogError = false
      if (query.has('accounts') && remote.available()) {
        try { accounts = (await remote.read(request.signal, query.has('refresh'))).rows }
        catch { catalogError = true }
      }
      const { state, ip, url, message } = bridge?.status() ?? { state: 'disabled' }
      return json({ ...config, nonce, state, ip, url: state === 'login' ? loginUrl(url) : undefined,
        message, accounts: state === 'connected' ? accounts : undefined, catalogError })
    },
  }
}

export function apply(ctx, config) {
  return mount(ctx, config, async options => (await import('./bridge.js')).createBridge(ctx, options))
}

export async function mount(ctx, config = {}, start) {
  const { enabled = false, peer = '' } = config
  if (typeof enabled !== 'boolean' || !validPeer(peer)) throw new Error('Invalid remote LLM settings')
  if (enabled) ctx.on('llm/stream', remoteOnly)
  const { LlmAdapter } = await ctx.loader.import('@deepseek-ai/dsh-llm')
  const bridge = enabled ? await start({ mode: 'remote', peer }) : undefined
  const remote = createRemote(LlmAdapter, bridge, peer, () => ctx.emit('llm/models-updated', provider))
  ctx.effect(() => () => remote.close(), 'LLM remote: tunnel')
  ctx.connection.fetch.register(settingsRoute(ctx, { enabled, peer }, bridge, remote))
  if (enabled && peer) ctx.llm.registerAdapter([provider], remote.adapter)
}
