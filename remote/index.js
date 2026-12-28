import { randomBytes } from 'node:crypto'
import { installSearch } from './search.js'
import { publicCode } from './search-policy.js'
import { installDefaults } from './defaults.js'
import { installAgentPreferences, defaultLoad } from './agents.js'
import { installRetries, trackSteps } from './retries.js'
import { supervise } from './supervisor.mjs'
import { isPreflightError } from './preflight.js'
import { AttachmentError } from './attachments.mjs'
import { createRemote, hasAttachments, provider, validPeer } from './adapter.js'

export const name = 'dsh-llm-remote'
export const inject = ['loader', 'connection', 'llm', 'storageDomain', 'attachments']

export async function* routeAttachments(options, next, adapter) {
  if (options.provider === provider && hasAttachments(options.messages)) {
    // Send original attachment references before DSH projects them to paths.
    try { return yield* adapter.stream(options) }
    catch (error) {
      options.signal?.throwIfAborted()
      const failure=attachmentFailure(error)
      yield {type:'finish',reason:{kind:'error',failure}}
      return
    }
  }
  // Explicit local routes are owned by their normal DSH adapters, even offline.
  yield* next()
}

function attachmentFailure(error) {
  if (error?.code==='REMOTE_UNCERTAIN') return {code:'REMOTE_UNCERTAIN',message:'Связь прервалась после отправки. Результат неизвестен; автоматический повтор отключён.'}
  if (isPreflightError(error)) return {code:error.code,message:error.message}
  if (error instanceof AttachmentError) return {code:'REMOTE_ATTACHMENT',message:error.message}
  const message=error?.message
  if (['Нет связи с удалённым шлюзом. Запрос не повторён.','Remote LLM is not connected. Check Settings → LLM · Client.',
       'Remote LLM disconnected','Gateway is unavailable'].includes(message)) return {code:'TRANSPORT',message:'Нет связи с рабочим шлюзом.'}
  if (message==='Remote account or model unavailable. Select it again.') return {code:'REMOTE_ROUTE',message:'Аккаунт или модель недоступны на шлюзе.'}
  if (message==='Шлюз занят. Повторите позже.' || message==='Очередь туннеля заполнена. Запрос не отправлен.') return {code:'RATE_LIMIT',message}
  if (message==='Истекло время ожидания в очереди туннеля. Запрос не отправлен.' || message==='Превышено время ожидания ответа шлюза.') return {code:'TIMEOUT',message}
  if (message==='Сообщение превышает допустимый размер канала.') return {code:'TUNNEL_SIZE',message}
  if (message==='Шлюз отклонил запрос. Проверьте аккаунт и модель.') return {code:'REMOTE_ROUTE',message}
  return {code:'REMOTE_ATTACHMENT',message:'Ошибка передачи вложения. Проверьте версию шлюза, формат и поддержку изображений моделью.'}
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
export function settingsRoute(ctx, config, bridge, remote, prefs, agents) {
  const nonce = randomBytes(32).toString('hex')
  const entry = ctx.fiber.entry
  let saving = false
  return {
    path: '/api/dsh-llm-remote', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'POST') {
        if (request.headers.get('x-llm-remote') !== nonce || request.headers.get('content-type') !== 'application/json') {
          return json({ error: 'reload' }, 403)
        }
        const body = await request.json().catch(() => null)
        if (['searchPolicy','searchPrepare','searchTest'].includes(body?.action)) {
          try {
            if (body.action==='searchPrepare') return json({challenge:await agents.search.prepareTest(body.search,request.signal)})
            if (body.action==='searchTest') return json({test:await agents.search.runTest(body.search,request.signal),search:agents.search.snapshot()})
            return json({search:await agents.search.save(body.search,request.signal)})
          } catch(error) {return json({error:'searchFailed',code:publicCode(error,request.signal)},409)}
        }
        if (body?.action==='mixed') {
          try { return json({mixed:await agents.mixed.save(body.mixed,request.signal)}) }
          catch {return json({error:'mixedFailed'},409)}
        }
        if (body?.action==='loadPolicy') {
          try {
            const loadPolicy=await agents.load.save(body.loadPolicy,body.base)
            bridge?.refreshPolicy?.()
            return json({loadPolicy})
          } catch { return json({error:'loadFailed'},409) }
        }
        if (body?.action==='agents') {
          const policy=body.agentPolicy
          if (policy?.defaultModel!==null || !Array.isArray(policy.allowed)) return json({error:'invalid'},400)
          try { return json({agentPolicy:await agents.save(body.agentPolicy,request.signal)}) }
          catch { return json({error:'agentsFailed'},409) }
        }
        if (body?.action==='default') {
          try { return json({defaultModel:await prefs.save(body.defaultModel)}) }
          catch { return json({error:'defaultFailed'},409) }
        }
        if (body?.action==='resets' || body?.action==='reset') {
          const id=body.accountId, c=body.confirmation
          if (!remote.available() || !bridge.status().features?.includes('reset') || typeof id!=='string' || !/^chatgpt:[a-zA-Z0-9_-]{1,160}$/.test(id)) return json({error:'resetFailed'},409)
          if (body.action==='reset' && (!['begin','advance','cancel','consume'].includes(c?.action) || typeof c.token!=='string' || !/^[a-f0-9]{64}$/.test(c.token))) return json({error:'resetFailed'},400)
          try {
            const result=body.action==='resets' ? await bridge.resets(id,request.signal) : await bridge.reset(id,{action:c.action,token:c.token},request.signal)
            if (result.accountId!==id) throw Error()
            return json(result)
          } catch { return json({error:'resetFailed'},409) }
        }
        if (body?.action!==undefined) return json({error:'invalid'},400)
        if (typeof body?.enabled !== 'boolean' || !validPeer(body.peer)) return json({ error: 'invalid' }, 400)
        const editor = ctx.get('configEditor')
        if (!entry || !editor) return json({ error: 'saveFailed' }, 409)
        if (saving || request.signal.aborted) return json({ error: 'saveFailed' }, 409)
        saving = true
        try {
          await editor.edit(entry, current => ({ ...current, enabled: body.enabled, peer: body.peer }))
          return json({ ok: true })
        } catch { return json({ error: 'saveFailed' }, 409) }
        finally { saving = false }
      }
      const query = new URL(request.url).searchParams
      if (query.has('searchCheck')) return json({nonce,search:await agents.search.inspect(request.signal)})
      if (query.has('mixedModels')) {
        try {return json({nonce,mixedModels:await agents.mixed.catalog(request.signal)})}
        catch {return json({error:'mixedFailed'},503)}
      }
      if (query.has('agentModels')) {
        try {return json({nonce,agentModels:await remote.agentModels(request.signal)})}
        catch {return json({error:'catalogError'},503)}
      }
      let accounts, catalogError = false
      if (query.has('accounts') && remote.available()) {
        try { accounts = (await remote.read(request.signal, query.has('refresh'))).rows }
        catch { catalogError = true }
      }
      const { state, ip, url, message, active, queued, limit, heavyActive, heavyQueued, lanes, restarts, restartAt } = bridge?.status(remote.accountLabel) ?? { state: 'disabled' }
      // Quarantine of the preferences domain must not hide search diagnostics.
      // Omit unreadable forms only from this view, never change enforcement.
      const view=fn=>{try {return fn()} catch {return null}}
      return json({ ...config, nonce, state, ip, defaultModel:prefs?.get()??null, url: state === 'login' ? loginUrl(url) : undefined,
        restarts,restartAt,recovery:remote.recovery?.()??null,mixed:view(()=>agents?.mixed?.get()),
        loadPolicy:view(()=>agents?.load?.get()??defaultLoad), lanes:lanes??[],search:agents?.search?.snapshot(),
        message, active, queued, limit, heavyActive, heavyQueued, agentPolicy:view(()=>agents?.get()??null),
        accounts: state === 'connected' ? accounts : undefined, catalogError })
    },
  }
}

export async function apply(ctx, config) {
  return mount(ctx, config, async options => {
    const {createBridge}=await import('./bridge.js')
    return supervise(()=>createBridge(ctx,options))
  })
}

// Only an ordinary conversation belonging to a live top-level session may
// claim a lead slot. Background summaries and title requests share its id.
export function isLead(ctx,options) {
  if (!options.sessionId || options.purpose!==undefined) return false
  const header=ctx.get('agents')?.get(options.sessionId)?.session?.header
  return !!header && header.origin!=='subagent' && header.origin!=='side' && (header.delegationDepth??0)===0
}

export async function mount(ctx, config = {}, start) {
  const { enabled = false, peer = '' } = config
  if (typeof enabled !== 'boolean' || !validPeer(peer)) throw new Error('Invalid remote LLM settings')
  const prefs = ctx.storageDomain ? await installDefaults(ctx) : undefined
  const { LlmAdapter,LlmError } = await ctx.loader.import('@deepseek-ai/dsh-llm')
  let agents
  const loadPolicy=()=>agents?.load.get()??defaultLoad
  const bridge = enabled ? await start({ mode: 'remote', peer, loadPolicy }) : undefined
  // The host may unload this fiber while start() is suspended. Register
  // cleanup before installing any hooks or reading further services.
  if (ctx.fiber?.signal?.aborted) { await bridge?.close(); return }
  let remote
  try {
    ctx.effect(() => () => remote ? remote.close() : bridge?.close(), 'LLM remote: tunnel')
  } catch (error) { await bridge?.close(); throw error }
  const steps=enabled && peer && ctx.storageDomain ? trackSteps(ctx) : undefined
  remote = createRemote(LlmAdapter, bridge, peer, () => ctx.emit('llm/models-updated', provider),
    () => ctx.get('subagentModelSelection')?.defaultRoute(), options=>isLead(ctx,options),
    {LlmError,steps,allowed:()=>ctx.get('subagentModelSelection')?.allowedRoutes()})
  if (enabled) ctx.on('llm/stream', (options,next)=>routeAttachments(options,next,remote.adapter))
  agents=ctx.storageDomain ? await installAgentPreferences(ctx,remote) : undefined
  if (agents) agents.search=installSearch(ctx,remote,bridge,agents.table)
  if (enabled && peer && agents) installRetries(ctx,loadPolicy)
  ctx.connection.fetch.register(settingsRoute(ctx, { enabled, peer }, bridge, remote,prefs,agents))
  if (enabled && peer) ctx.llm.registerAdapter([provider], remote.adapter)
}
