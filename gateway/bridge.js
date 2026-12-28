import { spawn } from 'node:child_process'
import { isIPv4 } from 'node:net'
import { randomUUID, createHash } from 'node:crypto'
import { packAttachments, unpackAttachments } from './attachments.mjs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { feature,issue,safeCode,searchInput,searchOutput } from './search.mjs'

const MAX = 16 * 1024 * 1024 - 1024
const PART = 3 * 1024 * 1024, TOTAL = 160 * 1024 * 1024
const LIMIT = 32, LEGACY = 8, QUEUE = 128
const confirmationValid = value => ['begin','advance','cancel','consume'].includes(value?.action) && typeof value.token === 'string' && /^[a-f0-9]{64}$/.test(value.token)
const OFFLINE = 'Нет связи с удалённым шлюзом. Запрос не повторён.'
const UNCERTAIN = 'Запрос отправлен, но результат неизвестен. Автоматический повтор отключён.'
const ERRORS = {
  busy: 'Шлюз занят. Повторите позже.',
  full: 'Очередь туннеля заполнена. Запрос не отправлен.',
  wait: 'Истекло время ожидания в очереди туннеля. Запрос не отправлен.',
  failed: 'Шлюз отклонил запрос. Проверьте аккаунт и модель.',
  timeout: 'Превышено время ожидания ответа шлюза.',
  size: 'Сообщение превышает допустимый размер канала.',
  attachment: 'Шлюз не смог принять вложение. Проверьте формат и размер.',
}
const fields = ['model','reasoningEffort','messages','system','tools','toolHistory','temperature','maxTokens','stop','purpose']
const types = new Set(['block-start','text-delta','reasoning-delta','tool-call-delta','block-end','usage','finish'])
const partialOutput=chunk=>chunk.type!=='usage' || Object.values(chunk.usage??{}).some(n=>typeof n==='number' && n>0)
function request(options, resolve) {
  if (!options || typeof options.model !== 'string' || !options.model || !Array.isArray(options.messages)) throw Error('failed')
  const out = Object.fromEntries(fields.filter(k => Object.hasOwn(options,k)).map(k => [k,options[k]]))
  // Only a hint for auxiliary binding policy, never a credential or a home ID.
  if (!resolve) out.hasSession=typeof options.sessionId==='string' && !!options.sessionId.trim()
  else if (typeof options.hasSession==='boolean') out.hasSession=options.hasSession // omitted by legacy peers
  out.messages = out.messages.map(m => {
    if (!Array.isArray(m.content)) throw Error('failed')
    if (!resolve || !m.source) return m
    const {replayState, ...source} = m.source
    if (m.role === 'assistant') source.replayState = resolve(replayState?.response?.remoteRef)
    return {...m,source}
  })
  return out
}

// Account for JSON and base64 *before* any attachment reads. Keep this
// reservation through generation: the receiver may retain the decoded images.
function estimate(options) {
  const body=request(options)
  let bytes=Buffer.byteLength(JSON.stringify(body))+4096, media=0
  for (const message of body.messages) for (const block of message.content) {
    if (block.type!=='image' && block.type!=='file') continue
    media++
    const n=block.attachment?.bytes
    if (!Number.isSafeInteger(n) || n<0) return {weight:TOTAL,heavy:true}
    bytes+=4*Math.ceil(n/3)+1024
  }
  return {weight:Math.min(TOTAL,bytes),heavy:bytes>=PART || media>=16 || body.messages.length>=400}
}

// Only opaque, account-bound references cross the boundary for replay metadata.
function replayCache() {
  const items = new Map()
  let bytes = 0
  return {
    get(key, account) {
      const item = items.get(key)
      if (item?.account === account && item.until > Date.now()) return item.value
    },
    put(value, account) {
      const key = randomUUID(), size = Buffer.byteLength(JSON.stringify(value))
      if (size > MAX) return undefined
      items.set(key, {value, account, size, until:Date.now()+3600000})
      bytes += size
      while (items.size > 256 || bytes > 32*1024*1024) {
        const oldest = items.keys().next().value
        bytes -= items.get(oldest).size
        items.delete(oldest)
      }
      return {response:{remoteRef:key}}
    }
  }
}

// Only constants and validated numbers may cross this boundary. Provider
// messages, headers, request IDs and exception causes can contain credentials,
// submitted images, command output or user text. Never relay or log them.
const reasons = {
  CONTEXT_WINDOW_EXCEEDED:'Превышено окно контекста модели. Уменьшите историю или начните новый чат со сводкой.',
  REQUEST_TOO_LARGE:'Запрос слишком велик по объёму данных. Сократите историю и вложения.',
  IMAGE_LIMIT:'Провайдер отклонил количество или размер изображений. Уменьшите число кадров или их разрешение.',
  IMAGE_OFFLOAD_REQUIRED:'Для этого запроса требуется выгрузить часть изображений из контекста.',
  INVALID_IMAGE:'Провайдер не принял формат или данные изображения.',
  CONTENT_FILTER:'Провайдер сообщил о блокировке запроса фильтром содержимого.',
  INVALID_REQUEST:'Провайдер отклонил параметры или содержимое запроса. Проверьте модель, историю и инструменты.',
  INVALID_TOOL_ARGUMENTS:'Модель вернула некорректные аргументы инструмента.',
  AUTH:'Проверьте вход в аккаунт и доступ к модели на рабочем ПК.',
  RATE_LIMIT:'Провайдер временно ограничил частоту запросов.',
  QUOTA:'Провайдер сообщил об исчерпании квоты. Проверьте лимиты аккаунта.',
  SERVER:'Ошибка сервера провайдера.',
  TRANSPORT:'Нарушена связь между рабочим ПК и провайдером модели.',
  STREAM_CLOSED:'Поток провайдера оборвался до завершения ответа.',
  TIMEOUT:'Истекло время ожидания провайдера на рабочем ПК.',
  EMPTY_RESPONSE:'Модель завершила запрос без содержимого.',
  ABORTED:'Генерация остановлена.',
  UNKNOWN_MODEL:'Модель недоступна на выбранном аккаунте.',
  REMOTE_ROUTE:'Шлюз не подтвердил доступ к аккаунту, модели или выбранному режиму.',
  REASONING_DEADLINE_EXCEEDED:'Достигнут предел времени Persistent.',
  MODE_CAPACITY:'Достигнут лимит одновременных сессий Persistent.',
  REMOTE_ATTACHMENT:'На рабочем ПК не удалось обработать вложения. Проверьте формат и размер.',
  GATEWAY_TIMEOUT:'Истекло время выполнения запроса на шлюзе.',
  PI_AI_ERROR:'Адаптер pi-ai сообщил об ошибке без распознанной причины.',
  REMOTE_UNCLASSIFIED:'Не удалось определить причину ошибки провайдера.',
  GATEWAY_STREAM:'Шлюз не смог подготовить или выполнить запрос к модели.',
  CATALOG_NETWORK:'Рабочий ПК не смог получить каталог ChatGPT. Проверка доступа к модели не завершена.',
  CATALOG_TIMEOUT:'Рабочий ПК не дождался ответа каталога ChatGPT.',
  CATALOG_THROTTLED:'ChatGPT ограничил частоту проверки каталога. Подождите перед следующей попыткой.',
  DISCOVERY_FAILED:'Не удалось подтвердить доступность модели в каталоге провайдера.',
}
function category(raw,status,fallback) {
  const code=typeof raw?.code==='string' ? raw.code : ''
  if (code==='CONTEXT_WINDOW_EXCEEDED' || code==='QUOTA' || code==='ABORTED') return code
  if (code==='insufficient_quota') return 'QUOTA'
  if (status===401 || status===403) return 'AUTH'
  if (status===413) return 'REQUEST_TOO_LARGE'
  if (status===429) return 'RATE_LIMIT'
  if (status===425) return 'SERVER'
  if (status===408 || status===504) return 'TIMEOUT'
  if (status>=500) return 'SERVER'
  // Multi-Account 0.5.17: UNKNOWN + exact code. 0.5.18: DISCOVERY_FAILED
  // with an explicit reason prefix after its own second catalog GET.
  if (!status && (!code || code==='UNKNOWN' || code==='DISCOVERY_FAILED') && typeof raw?.message==='string') {
    const prefix=/^(CATALOG_NETWORK|CATALOG_TIMEOUT)(?::|$)/.exec(raw.message)
    if (prefix) return prefix[1]
    if (raw.message==='CATALOG_THROTTLED') return raw.message
    if (['CATALOG_ACCOUNT_CHANGED','CONTEXT_WINDOW_UNAVAILABLE','MODE_UNAVAILABLE'].includes(raw.message)) return 'REMOTE_ROUTE'
    if (['CATALOG_AUTH_REJECTED','CATALOG_SIGNED_OUT','CATALOG_TOKEN_EXPIRED'].includes(raw.message)) return 'AUTH'
  }
  if (['CATALOG_AUTH_REJECTED','CATALOG_SIGNED_OUT','CATALOG_TOKEN_EXPIRED'].includes(code)) return 'AUTH'
  if (['CATALOG_ACCOUNT_CHANGED','MODE_UNAVAILABLE','CONTEXT_WINDOW_UNAVAILABLE'].includes(code)) return 'REMOTE_ROUTE'
  if (code==='context_length_exceeded') return 'CONTEXT_WINDOW_EXCEEDED'
  if (code==='rate_limit_exceeded') return 'RATE_LIMIT'
  if (code==='SESSION_ACCOUNT_REQUIRED' || code==='NO_ADAPTER') return 'REMOTE_ROUTE'
  if (Object.hasOwn(reasons,code) && !['PI_AI_ERROR','INVALID_REQUEST'].includes(code) &&
      !(status>=400 && ['SERVER','TIMEOUT','TRANSPORT','STREAM_CLOSED','EMPTY_RESPONSE','RATE_LIMIT','INVALID_TOOL_ARGUMENTS'].includes(code))) return code
  // Some adapters flatten application-level errors into a generic 400 or a
  // terminal SSE event with no HTTP error. Match only specific signatures.
  const text=typeof raw?.message==='string' ? raw.message.slice(0,2048) : ''
  if (/\bcontext_length_exceeded\b|maximum context length|exceeds? (?:the )?context window|input exceeds the context window/i.test(text)) return 'CONTEXT_WINDOW_EXCEEDED'
  if (/payload too large|request (?:body )?too large|failed to buffer the request body: length limit exceeded/i.test(text)) return 'REQUEST_TOO_LARGE'
  if (/too many images|image_too_large|maximum number of images|image (?:size )?exceeds/i.test(text)) return 'IMAGE_LIMIT'
  if (/\binvalid_image(?:_format|_url)?\b|unsupported image format/i.test(text)) return 'INVALID_IMAGE'
  if (/\b(?:content_policy_violation|content_filter|safety_identifier_blocked)\b/i.test(text)) return 'CONTENT_FILTER'
  if (status>=400 || code==='INVALID_REQUEST') return 'INVALID_REQUEST'
  // Node fetch wraps transport failures in TypeError.cause. Never forward
  // the raw exception or infer retryability from free-form error messages.
  const networkCode=(!code || code==='UNKNOWN' || code==='PI_AI_ERROR') ? raw?.cause?.code : code
  if (['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(networkCode)) return 'TIMEOUT'
  if (['ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','UND_ERR_SOCKET','EPIPE','ENETUNREACH','EHOSTUNREACH'].includes(networkCode)) return 'TRANSPORT'
  return code==='PI_AI_ERROR' ? code : fallback
}
export function safeFailure(raw,kind='error',fallback='REMOTE_UNCLASSIFIED') {
  const status=Number.isInteger(raw?.status) && raw.status>=400 && raw.status<=599 ? raw.status : undefined
  const offload=kind==='error' && raw?.code==='IMAGE_OFFLOAD_REQUIRED'
  const count=offload && Number.isInteger(raw.offloadImages) && raw.offloadImages>=1 && raw.offloadImages<=128 ? raw.offloadImages : 0
  const code=kind==='aborted' ? 'ABORTED' : offload ? (count ? 'IMAGE_OFFLOAD_REQUIRED' : 'IMAGE_LIMIT') : category(raw,status,fallback)
  // Multi-Account caches failed checks for ten seconds. Do not retry into
  // that same cached failure, or shorten a longer upstream instruction.
  const floor=code==='CATALOG_NETWORK'||code==='CATALOG_TIMEOUT'?11000:0
  const delay=Number.isFinite(raw?.providerRetryAfterMs) ? Math.max(floor,raw.providerRetryAfterMs) : floor
  const retry=Number.isFinite(delay) && delay>0 && delay<=2147483647 ? Math.ceil(delay) : undefined
  const message=`${reasons[code]}${status ? ` HTTP ${status}.` : ''}${retry ? ` Пауза: ${Math.ceil(retry/1000)} с.` : ''}`
  return {code,message,...(count && {offloadImages:count}),...(status && {status}),...(retry && {providerRetryAfterMs:retry})}
}

function finish(chunk, cache, account) {
  const {kind,failure} = chunk.reason
  if (kind === 'aborted' || kind === 'error') {
    return {type:'finish',reason:{kind,failure:safeFailure(failure,kind)}}
  }
  if (!['stop','tool-calls','max-tokens'].includes(kind)) throw Error('failed')
  const cap=chunk.reason.maxTokens
  const reason=kind==='max-tokens' && Number.isSafeInteger(cap) && cap>0 ? {kind,maxTokens:cap} : {kind}
  return {type:'finish',reason,replayState:chunk.replayState && cache.put(chunk.replayState,account)}
}

// Discovery failed before inference: DSH waits on the affected step only.
// Do not throttle unrelated standard routes that need no catalog check.
const transient = new Set(['RATE_LIMIT','SERVER','TRANSPORT','TIMEOUT','STREAM_CLOSED'])
const normalFinish = new Set(['stop','tool-calls','max-tokens'])

function readPolicy(loadPolicy) {
  let settings
  try { settings=loadPolicy?.() } catch { /* use safe defaults */ }
  const {max,heavy,adaptive}=settings ?? {}
  const slots=Number.isInteger(max) && max>=1 && max<=LIMIT ? max : 6
  const cap=Math.min(slots,4)
  return {max:slots,heavy:Number.isInteger(heavy) && heavy>=1 && heavy<=cap ? heavy : Math.min(2,cap),adaptive:adaptive!==false}
}

export function createBridge(ctx, {mode,peer='',peers,providers,loadPolicy}, launch = spawn) {
  if (!['gateway','remote'].includes(mode)) throw Error('Неизвестный режим')
  const multi=peers!==undefined
  if (multi && (mode!=='gateway' || peer!=='' || !Array.isArray(peers) || peers.length<2 || peers.length>8)) throw Error('Invalid gateway client list')
  const addresses=multi?[...peers]:peer===''?[]:[peer]
  const allowed=new Set(addresses)
  if (allowed.size!==addresses.length || addresses.some(ip=>{
    if (typeof ip!=='string' || !isIPv4(ip)) return true
    const [a,b]=ip.split('.').map(Number)
    return a!==100 || b<64 || b>127
  })) throw Error('Invalid tunnel peer')
  const status = {state:'starting',ip:'',url:'',message:''}
  const diagnostics={completed:0,failed:0,recovered:0,aborted:0,offloads:0,errors:[],offloadEvents:[]}
  // Correlate only an opaque client step nonce within the same connection,
  // account and route. No session names, message content or upstream IDs.
  const attempts=new Map()
  function remember(key,event,offload) {
    if (!key) return
    const now=Date.now()
    for (const [k,v] of attempts) if (now-v.time>3600000) attempts.delete(k)
    const series=attempts.get(key)??{failed:0,events:[]}
    if (!offload) series.failed++
    series.time=now
    series.events.push(event)
    if (series.events.length>64) series.events.shift()
    attempts.delete(key);attempts.set(key,series)
    if (attempts.size>256) attempts.delete(attempts.keys().next().value)
  }
  function recovered(key) {
    const series=attempts.get(key)
    if (!series) return
    attempts.delete(key)
    const now=Date.now()
    if (now-series.time>3600000) return
    diagnostics.recovered+=series.failed
    for (const event of series.events) event.recoveredAt=now
  }
  // Remote has a single pending queue. Gateway has one independent request
  // namespace per authenticated connection, with shared process-wide budgets.
  const pending = new Map(), clients = new Map(), cache = replayCache()
  function activeCount() {
    let size=0
    for (const client of clients.values()) size+=client.active.size
    return size
  }
  const searchSlots=new Set(),recentSearches=new Map()
  // Keep the most recent non-idempotent RPC IDs across channel replacement,
  // not payloads. A deliberate new DSH attempt always carries a fresh RPC ID.
  const writesByPeer=new Map(addresses.map(ip=>[ip,new Set()]))
  const cancellableStreams=new WeakSet()
  const waiting = [], running = new Set(), lanes=new Map()
  let heavyActive=0, policy=readPolicy(loadPolicy), policyEpoch=0, wakeTimer
  let limit = mode === 'gateway' ? LIMIT : LEGACY, budget = 0, buffered = 0
  function accountLane(account) {
    prune(Date.now())
    let lane=lanes.get(account)
    if (!lane) {
      lane={active:0,queued:0,background:0,heavy:0,limit:policy.max,wave:0,errors:0,successes:0,pausedUntil:0}
      lanes.set(account,lane)
    }
    return lane
  }
  function refreshPolicy() {
    const next=readPolicy(loadPolicy)
    const changed=next.max!==policy.max || next.adaptive!==policy.adaptive || next.heavy!==policy.heavy
    if (!changed) return
    if (policy.adaptive!==next.adaptive) policyEpoch++
    policy=next
    for (const lane of lanes.values()) {
      if (!policy.adaptive) {
        lane.pausedUntil=0; lane.errors=0; lane.successes=0; lane.wave++
      }
      lane.limit=lane.errors ? Math.min(lane.limit,policy.max) : policy.max
    }
    drain()
  }
  // Only an actual model outcome affects that account. The first transient
  // failure ends its admission wave: sibling errors cannot halve the limit
  // repeatedly, but a longer server-provided pause is still binding.
  function observe(lane,wave,epoch,reason) {
    if (!policy.adaptive || epoch!==policyEpoch) return
    if (reason?.kind==='error' && transient.has(reason.failure?.code)) {
      const delay=reason.failure.providerRetryAfterMs, now=Date.now()
      if (Number.isFinite(delay) && delay>0 && delay<=2147483647) {
        lane.pausedUntil=Math.max(lane.pausedUntil,now+Math.ceil(delay))
      }
      if (lane.wave===wave) {
        lane.wave++; lane.successes=0
        lane.limit=Math.max(1,Math.floor(lane.limit/2))
        lane.errors=Math.min(5,lane.errors+1)
        lane.pausedUntil=Math.max(lane.pausedUntil,now+Math.min(30000,2000*2**(lane.errors-1)))
      }
    } else if (lane.errors && lane.wave===wave && normalFinish.has(reason?.kind) && ++lane.successes>=3) {
      lane.successes=0
      lane.limit=Math.min(policy.max,lane.limit+1)
      if (lane.limit===policy.max) lane.errors=0
    }
    drain()
  }
  // Select among eligible lanes only. A blocked account cannot hold up
  // another. Allow three priority overtakes per older ticket; neither lead
  // chats nor background workers get unlimited preference. RPC stays FIFO.
  function selectTicket(now) {
    let oldest=-1, selected=-1, nextWake=Infinity
    for (let i=0;i<waiting.length;i++) {
      const {lane,heavy,lead,weight,search}=waiting[i]
      if (lane) {
        if (search && (lane.search || [...lanes.values()].filter(l=>l.search).length>=2)) continue
        if (lane.active>=lane.limit || (!lead && lane.background>=Math.max(1,lane.limit-1))) continue
        if (heavy && (heavyActive>=4 || lane.heavy>=policy.heavy)) continue
        if (lane.pausedUntil>now) { nextWake=Math.min(nextWake,lane.pausedUntil); continue }
      }
      if (oldest<0) oldest=i
      if (weight+budget<=TOTAL) {
        if (selected<0 || lead) selected=i
        if (lead || !lane) break
      }
      // Short requests may pass one waiting for bytes, but cannot keep
      // consuming its budget indefinitely. Do not lose that priority on abort.
      if (waiting[oldest].passed>=3) break
    }
    if (selected>=0 && selected!==oldest) waiting[oldest].passed++
    if (selected<0 && Number.isFinite(nextWake)) wakeTimer=setTimeout(drain,nextWake-now)
    return selected
  }
  function prune(now) {
    for (const [account,lane] of lanes) {
      if (lane.active || lane.queued) continue
      if (lane.pausedUntil<=now && (!lane.errors || now-lane.pausedUntil>=300000)) lanes.delete(account)
    }
  }
  const labelSalt=randomUUID()
  function snapshotLanes(labelFor) {
    const now=Date.now()
    prune(now)
    const rows=[]
    for (const [account,{active,queued,limit,pausedUntil}] of lanes) {
      if (active || queued || pausedUntil>now || limit<policy.max) {
        const row={active,queued,limit,pausedUntil:pausedUntil>now?pausedUntil:0}
        if (typeof labelFor==='function') {
          row.key=createHash('sha256').update(labelSalt).update(account).digest('hex').slice(0,8)
          row.label=labelFor(account)
        }
        rows.push(row)
      }
    }
    return rows
  }
  // FIFO applies to logical jobs, not each individual fragment. Never queue a
  // continuation behind its own job, or pre-pack a burst of 32 large images.
  function drain() {
    clearTimeout(wakeTimer)
    prune(Date.now())
    while (channel && !closed && waiting.length && running.size<limit) {
      const now=Date.now(), index=selectTicket(now)
      if (index<0) break
      const [ticket]=waiting.splice(index,1)
      const {lane,lead,heavy,search}=ticket
      const wave=lane?.wave, epoch=policyEpoch
      if (lane) {
        lane.queued--; lane.active++
        if (search) lane.search=true
        if (!lead) lane.background++
        if (heavy) {heavyActive++;lane.heavy++}
        // Avoid a synchronized retry burst at the end of a shared cooldown.
        if (lane.errors) lane.pausedUntil=now+500
      }
      ticket.detach()
      const ctrl = new AbortController()
      const cancel = () => ctrl.abort(ticket.signal.reason)
      ticket.signal?.addEventListener('abort',cancel,{once:true})
      running.add(ctrl); budget+=ticket.weight
      let observed=false
      ticket.resolve({signal:ctrl.signal,record(reason){
        if (!lane || observed || ctrl.signal.aborted || !running.has(ctrl)) return
        observed=true
        observe(lane,wave,epoch,reason)
      },release() {
        ticket.signal?.removeEventListener('abort',cancel)
        if (running.delete(ctrl)) {
          budget-=ticket.weight
          if (lane) {
            lane.active--
            if (search) lane.search=false
            if (!lead) lane.background--
            if (heavy) {heavyActive--;lane.heavy--}
          }
          drain()
        }
      }})
    }
  }
  function acquire(signal, weight, timeout, stream) {
    signal?.throwIfAborted()
    if (mode!=='remote' || !channel || closed) throw Error(OFFLINE)
    if (waiting.length>=QUEUE) throw Error(ERRORS.full)
    return new Promise((resolve,reject)=>{
      const abort=()=>ticket.fail(signal.reason)
      const timer=setTimeout(()=>ticket.fail(Error(ERRORS.wait)),timeout)
      const lane=stream && accountLane(stream.account)
      if (lane) lane.queued++
      const ticket={signal,weight,lane,lead:stream?.lead,heavy:stream?.heavy,search:stream?.search,passed:0,resolve,
        detach(){ clearTimeout(timer); signal?.removeEventListener('abort',abort) },
        fail(error) {
          const index=waiting.indexOf(ticket)
          if (index<0) return
          if (lane) lane.queued--
          waiting.splice(index,1); ticket.detach(); reject(error); drain()
        },
      }
      signal?.addEventListener('abort',abort,{once:true})
      waiting.push(ticket); drain()
    })
  }
  const uploads = new Map()
  let reserved = 0
  function release(key) {
    const upload = uploads.get(key)
    if (!upload) return
    clearTimeout(upload.timer); reserved -= upload.total; uploads.delete(key)
  }
  function appendPart(client,{key,index,total,body}) {
    if (typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key) || !Number.isSafeInteger(index) || index < 0 ||
        !Number.isSafeInteger(total) || total < 1 || total > TOTAL || typeof body !== 'string' || body.length>PART*4/3) throw Error('failed')
    const buf=Buffer.from(body,'base64')
    if (!buf.length || buf.length!==Math.min(PART,total-index*PART)) throw Error('failed')
    key=client.id+':'+key
    if (!index && !uploads.has(key)) {
      if (uploads.size>=LIMIT || total+reserved>TOTAL) throw Error('busy')
      uploads.set(key,{client,parts:[],total}); reserved+=total
    }
    const u=uploads.get(key)
    if (u?.total!==total || index!==u.parts.length) throw Error('failed')
    u.parts.push(buf); clearTimeout(u.timer); u.timer=setTimeout(()=>release(key),90000); u.timer.unref()
    return {index}
  }
  let channel = '', closed = false // channel is the Remote side only
  const live=client=>client ? clients.get(client.id)===client : !!channel
  const exe = fileURLToPath(new URL('./dsh-llm-tunnel.exe',import.meta.url))
  const env = {...process.env}
  for (const key of Object.keys(env)) {
    if (!/^(systemroot|windir|path|temp|tmp|localappdata|appdata|userprofile|programdata|homedrive|homepath|computername|username)$/i.test(key)) delete env[key]
  }
  const dir = join(process.env.DSH_PROFILE_DIR || join(homedir(),'.dsh'), 'llm-tunnel-state',mode)
  const proc = launch(exe, [], {windowsHide:true,stdio:['pipe','pipe','ignore'],env})
  const exited=new Promise(resolve=>proc.once('close',()=>resolve()))
  // Node has accepted the current line when write() returns false. Wait for
  // drain *before* serializing another one. Never retry an accepted frame.
  let paused=false, stall
  const outgoing=[]
  function flush() {
    clearTimeout(stall)
    paused=false
    while (!paused && outgoing.length) {
      const item=outgoing.shift()
      item.detach()
      try {
        if (closed || !live(item.client) || (!item.client && channel!==item.frame.channel)) throw Error(OFFLINE)
        item.signal?.throwIfAborted()
        item.verify?.()
        write(item.frame); item.resolve()
      } catch (error) { item.reject(error) }
    }
  }
  function write(obj) {
    const line = JSON.stringify(obj)+'\n'
    if (Buffer.byteLength(line) > MAX) throw Error(ERRORS.size)
    if (proc.stdin.destroyed || proc.stdin.writable===false || closed) throw Error(OFFLINE)
    if (!proc.stdin.write(line)) {
      paused=true
      stall=setTimeout(()=>close(true),45000)
      proc.stdin.once('drain',flush)
    }
  }
  async function send(data,signal,verify,client) {
    if (!live(client) || closed) throw Error(OFFLINE)
    signal?.throwIfAborted()
    const frame={channel:client?.id??channel,data:{v:1,...data}}
    if (!paused) {verify?.();return write(frame)}
    if (outgoing.length>=QUEUE) throw Error(ERRORS.busy)
    return new Promise((resolve,reject)=>{
      const abort=()=>{
        const index=outgoing.indexOf(item)
        if (index>=0) outgoing.splice(index,1)
        reject(signal.reason)
      }
      const item={client,signal,frame,verify,resolve,reject,detach:()=>signal?.removeEventListener('abort',abort)}
      signal?.addEventListener('abort',abort,{once:true}); outgoing.push(item)
    })
  }
  function drop(client) {
    if (!client || !live(client)) return
    clients.delete(client.id)
    for (const controller of client.active.values()) controller.abort()
    client.active.clear()
    for (const [key,u] of uploads) if (u.client===client) release(key)
    for (const key of attempts.keys()) if (key.startsWith(client.id+':')) attempts.delete(key)
    for (let i=outgoing.length-1;i>=0;i--) {
      const item=outgoing[i]
      if (item.client!==client) continue
      outgoing.splice(i,1); item.detach();item.reject(Error(OFFLINE))
    }
    status.state=clients.size?'connected':'disconnected'
  }
  function connectClient(frame) {
    // The helper derives peer from the tailnet socket, never frame.data.
    // A legacy helper without peer metadata is safe ONLY in single-IP mode.
    const ip=frame.peer===undefined && !multi?peer:frame.peer
    const id=frame.channel
    if (!allowed.has(ip) || ip===status.ip || typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || clients.has(id)) return
    for (const client of clients.values()) if (client.peer===ip) {
      if (multi || frame.peer!==undefined) return
      drop(client)
    }
    clients.set(id,{id,peer:ip,active:new Map(),recentWrites:writesByPeer.get(ip)})
    status.state='connected';status.message=''
  }
  function disconnect() {
    for (const client of clients.values()) drop(client)
    channel = ''
    attempts.clear()
    status.epoch=(status.epoch??0)+1
    status.features = []
    for (const item of outgoing.splice(0)) { item.detach(); item.reject(Error(OFFLINE)) }
    if (mode==='remote') limit=LEGACY
    for (const ticket of waiting.slice()) ticket.fail(Error(OFFLINE))
    for (const job of running) job.abort(Error(OFFLINE))
    clearTimeout(wakeTimer)
    running.clear(); budget=0; lanes.clear(); heavyActive=0
    for (const key of uploads.keys()) release(key)
    for (const p of pending.values()) p.fail(Error(OFFLINE))
  }
  function close(error = false) {
    if (closed) return
    closed = true
    clearTimeout(stall); proc.stdin.off('drain',flush)
    disconnect()
    status.state = error ? 'error' : 'closed'
    status.url = ''
    if (error && !status.message) status.message = 'Сетевой модуль не запущен или завершился.'
    proc.stdin.end()
    const killer = setTimeout(()=>{if (proc.exitCode == null && proc.pid) proc.kill()},3000)
    killer.unref()
    proc.once('exit',()=>clearTimeout(killer))
  }
  async function serve(client,msg,frameBytes) {
    const {active,recentWrites}=client
    const reply=(data,signal)=>send(data,signal,undefined,client)
    const {id,op,account,options} = msg
    if (op === 'cancel') {
      const current=active.get(id)
      if (current && cancellableStreams.delete(current)) diagnostics.aborted++
      current?.abort(); active.delete(id)
      if (typeof msg.transfer==='string') release(client.id+':'+msg.transfer)
      return
    }
    // A health check has no model or account access. It must still be able
    // to answer when every generation slot is occupied.
    if (op==='ping' && !active.has(id)) return reply({id,op,result:{ok:true}}).catch(()=>{})
    if (op==='search') {
      const error=code=>reply({id,op,result:{error:code}}).catch(()=>{})
      const searchKey=client.peer+':'+id
      if (active.has(id) || recentSearches.has(searchKey)) return
      if (typeof providers.search!=='function') return error('NO_ADAPTER')
      if (frameBytes>26000 || Object.keys(msg).some(k=>!['v','id','op','account','binding','query','maxResults','budgetMs'].includes(k))) return error('INVALID')
      let payload
      try {payload=searchInput(msg)} catch {return error('INVALID')}
      const now=Date.now()
      for (const [k,until] of recentSearches) if (until<=now) recentSearches.delete(k)
      if (activeCount()>=LIMIT || searchSlots.size>=2 || searchSlots.has(account) || recentSearches.size>=120) return error('LIMIT')
      recentSearches.set(searchKey,now+60000)
      const ctrl=new AbortController(),timeout=AbortSignal.timeout(payload.budgetMs)
      const signal=AbortSignal.any([ctrl.signal,timeout])
      active.set(id,ctrl);searchSlots.add(account)
      const expired=()=>{if (live(client) && active.get(id)===ctrl) void error('TIMEOUT')}
      timeout.addEventListener('abort',expired,{once:true})
      try {
        const result=searchOutput(await providers.search(payload,signal),payload.maxResults)
        if (!signal.aborted) await reply({id,op,result},signal)
      } catch(e) {if (live(client) && !signal.aborted) await error(safeCode(e))}
      finally {
        timeout.removeEventListener('abort',expired)
        if (active.get(id)===ctrl) active.delete(id)
        searchSlots.delete(account)
      }
      return
    }
    if (active.has(id) || !['catalog','stream','part','resets','reset'].includes(op)) return
    if (op==='stream' || op==='reset') {
      if (recentWrites.has(id)) return reply({id,op:'error',code:'failed'})
      recentWrites.add(id)
      if (recentWrites.size>4096) recentWrites.delete(recentWrites.values().next().value)
    }
    if (activeCount() >= LIMIT) return reply({id,op:'error',code:'busy'})
    const ctrl = new AbortController()
    const {signal} = ctrl
    active.set(id,ctrl)
    if (op==='stream') cancellableStreams.add(ctrl)
    const started=Date.now()
    let messageCount=0,imageCount=0,stage='request',requestBytes=0,partial=false,seriesKey
    function failureFrame(failure,kind='error') {
      cancellableStreams.delete(ctrl)
      // Older clients repack even DSH-marked images. Never ask them to
      // permanently offload occurrences they would keep retransmitting.
      if (failure.code==='IMAGE_OFFLOAD_REQUIRED' && msg.imageOffload!==true) {
        failure={code:'IMAGE_LIMIT',message:'Превышен лимит изображений. Для штатной выгрузки старых кадров обновите клиент до 1.6.0.'}
      }
      const ref=randomUUID().slice(0,8), time=Date.now()
      const event={ref,time,stage,ms:time-started,messageCount,imageCount,requestBytes,code:failure.code,status:failure.status,partial}
      if (failure.providerRetryAfterMs) event.retryAfterMs=failure.providerRetryAfterMs
      if (kind==='aborted' || failure.code==='ABORTED') {
        diagnostics.aborted++
        attempts.delete(seriesKey)
      } else {
        const offload=failure.code==='IMAGE_OFFLOAD_REQUIRED'
        if (offload) {
          diagnostics.offloads++
          event.offloadImages=failure.offloadImages
        } else diagnostics.failed++
        const events=offload?diagnostics.offloadEvents:diagnostics.errors
        events.unshift(event)
        if (events.length>32) events.pop()
        remember(seriesKey,event,offload)
      }
      const message=`${failure.message} [${failure.code} · ${ref}]`
      return {id,op:'chunk',chunk:{type:'finish',reason:{kind,failure:{...failure,message}}}}
    }
    const timer = setTimeout(()=>{
      if (signal.aborted) return
      ctrl.abort()
      active.delete(id)
      void reply(op==='stream' ? failureFrame(safeFailure({code:'GATEWAY_TIMEOUT'})) : {id,op:'error',code:'timeout'}).catch(()=>{})
    },op !== 'stream' ? 44000 : msg.persistent ? 86400000 : 1800000)
    // Providers can be slow to unwind (or ignore abort). Do not let a 24 h
    // persistent watchdog keep a closed plugin and its payload alive.
    const stopTimer=()=>clearTimeout(timer)
    signal.addEventListener('abort',stopTimer,{once:true})
    try {
      if (op === 'catalog') {
        const result = await providers.catalog(signal)
        const features=['parts','reset','ping','steps']
        if (typeof providers.search==='function') features.push(feature)
        if (!signal.aborted) await reply({id,op:'catalog',result,features,limit:LIMIT},signal)
        return
      }
      if (op === 'part') { await reply({id,op,result:appendPart(client,msg)},signal); return }
      if (typeof account !== 'string' || !account.length || account.length>512) throw Error('failed')
      if (op==='resets' || op==='reset') {
        if (!/^chatgpt:[a-zA-Z0-9_-]{1,160}$/.test(account) || (op==='reset' && !confirmationValid(msg.confirmation))) throw Error('failed')
        const result = op==='resets' ? await providers.resets(account,signal,client.id) : await providers.reset(account,msg.confirmation,signal,client.id)
        if (!signal.aborted) await reply({id,op,result},signal)
        return
      }
      let payload = msg
      if (msg.transfer) {
        if (typeof msg.transfer!=='string') throw Error('failed')
        const transfer=client.id+':'+msg.transfer
        const u=uploads.get(transfer)
        if (!u || u.parts.length!==Math.ceil(u.total/PART)) throw Error('failed')
        release(transfer)
        requestBytes=u.total
        payload=JSON.parse(Buffer.concat(u.parts,u.total).toString('utf8'))
      } else requestBytes=frameBytes
      const replayOwner=JSON.stringify([client.peer,account])
      const args = request(payload.options, key=>cache.get(key,replayOwner))
      if (typeof msg.stepToken==='string' && /^[a-f0-9]{32}$/.test(msg.stepToken) && typeof account==='string' && account.length<=512 && args.model.length<=512) {
        seriesKey=client.id+':'+JSON.stringify([account,args.model,typeof args.reasoningEffort==='string'?args.reasoningEffort.slice(0,64):null,msg.stepToken])
      }
      messageCount=args.messages.length
      imageCount=payload.attachments?.filter(a=>a?.type==='image').length ?? 0
      if (Boolean(msg.persistent)!==(args.reasoningEffort==='persistent')) throw Error('failed')
      if (msg.persistent && typeof msg.session==='string' && /^[a-f0-9]{64}$/.test(msg.session)) args.sessionId=msg.session
      async function dispatch(imageContext) {
        stage='attachments'
        args.messages=await unpackAttachments(imageContext,args.messages,payload.attachments,signal)
        // Release base64 after decoding instead of retaining it during inference.
        payload.attachments=undefined;payload.options=undefined
        signal.throwIfAborted()
        stage='provider'
        for await (const chunk of providers.stream(account,{...args,signal},client.peer)) {
          if (signal.aborted) return
          if (!types.has(chunk.type)) throw Error('failed')
          if (chunk.type === 'finish') return finish(chunk,cache,replayOwner)
          await reply({id,op:'chunk',chunk},signal)
          if (partialOutput(chunk)) partial=true
        }
        throw Object.assign(Error('Missing finish'),{code:'STREAM_CLOSED'})
      }
      let end
      if (payload.attachments?.some(a=>a?.type==='image')) {
        stage='media'
        await providers.validateMedia(account,args.model,signal)
        end=await providers.withImages(signal,dispatch)
      } else end=await dispatch({})
      if (!signal.aborted) {
        cancellableStreams.delete(ctrl)
        const failed=end.reason.kind==='error' || end.reason.kind==='aborted'
        const frame=failed ? failureFrame(end.reason.failure,end.reason.kind) : {id,op:'chunk',chunk:end}
        stage='delivery'
        await reply(frame,signal)
        if (!failed) {
          diagnostics.completed++
          if (!signal.aborted) recovered(seriesKey)
        }
      }
    } catch (e) {
      if (op==='stream' && !signal.aborted && stage!=='request' && stage!=='delivery' && e?.message!==ERRORS.size) {
        // DSH LlmError.fromFailure keeps structured fields such as
        // offloadImages on .failure rather than on the thrown wrapper.
        const source=typeof e?.failure?.code==='string' ? e.failure : e
        const failure=safeFailure(source,'error',stage==='provider'?'GATEWAY_STREAM':'REMOTE_ATTACHMENT')
        await reply(failureFrame(failure),signal).catch(()=>{})
        return
      }
      if (!signal.aborted) await reply({id,op:'error',code:e?.code==='REMOTE_ATTACHMENT'?'attachment':e?.message === ERRORS.size ? 'size':'failed'},signal).catch(()=>{})
    } finally {
      signal.removeEventListener('abort',stopTimer)
      clearTimeout(timer)
      if (active.get(id)===ctrl) active.delete(id)
    }
  }
  function receive(line) {
    if (closed) return
    try {
      const frameBytes=Buffer.byteLength(line)
      if (frameBytes>MAX+1024) throw Error()
      const frame = JSON.parse(line)
      if (frame.event) {
        switch(frame.event) {
          case 'login': {
            const url = new URL(frame.url)
            if (url.origin !== 'https://login.tailscale.com' || url.username || url.password) throw Error()
            status.url = url.href
            break
          }
          case 'ready': status.ip = frame.ip; status.url = ''; break
          case 'connected':
            if (mode==='gateway') return connectClient(frame)
            if (frame.peer!==undefined && frame.peer!==peer) return
            if (!peer || !frame.channel) throw Error()
            disconnect(); channel = frame.channel; break
          case 'disconnected':
            if (mode==='gateway') {
              if (frame.channel===undefined && !multi) return drop(clients.values().next().value)
              return drop(clients.get(frame.channel))
            }
            if (frame.channel!==undefined && frame.channel!==channel) return
            disconnect(); status.url=''; break
          case 'error': disconnect(); status.url=''; break
          default: return
        }
        status.state = frame.event
        status.message = frame.event === 'error' ? 'Ошибка tsnet. Проверьте сеть и адрес узла.' : ''
        return
      }
      const client=clients.get(frame.channel)
      if (mode==='gateway' ? !client : !channel || frame.channel!==channel) return
      const msg = frame.data
      if (msg?.v !== 1 || typeof msg.id !== 'string' || !/^[a-f0-9-]{36}$/.test(msg.id)) return
      if (mode === 'gateway') serve(client,msg,frameBytes).catch(()=>{
        // A single channel's failed reply must not retire the shared listener.
        if (proc.stdin.destroyed || proc.stdin.writable===false) close(true)
      })
      else pending.get(msg.id)?.push(msg)
    } catch { close(true) }
  }
  for (const s of [proc,proc.stdin,proc.stdout]) s.on('error',()=>close(true))
  proc.once('exit',()=>close(true))
  const lines = createInterface({input:proc.stdout,crlfDelay:Infinity})
  lines.on('line',receive).on('error',()=>close(true)).on('close',()=>close(true))
  try { write({mode,peer,dir,...multi && {peers:addresses}}) } catch { close(true) }

  async function* call(op, payload, signal, job,verify) {
    if (mode !== 'remote' || !channel || closed) throw Error(OFFLINE)
    signal?.throwIfAborted()
    const id = randomUUID(), initial = channel, queue = []
    const timeout=op==='ping' ? 8000 : op !== 'stream' ? 45000 : payload.persistent ? 86400000 : 300000
    const transfer=payload.transfer
    let failure, wake, timer, bytes=0, done=false, submitted=false, partial=false
    // A caller can pause at a yield indefinitely. Cancellation, disconnect and
    // timeout must not need a subsequent next() to release the server slot.
    function cleanup() {
      if (!pending.delete(id)) return
      clearTimeout(timer); buffered-=bytes; bytes=queue.length=0
      signal?.removeEventListener('abort',abort)
      if (!done && op!=='ping' && initial === channel) void send({id,op:'cancel',transfer}).catch(()=>{})
      job?.release()
    }
    function fail(e) {
      // Local preflight/queue failures are safe to retry. Once a stream frame
      // may have reached the peer, a lost reply is not proof of failure.
      if (submitted && (e?.message===OFFLINE || e?.message===ERRORS.timeout)) {
        const code='REMOTE_UNCERTAIN'
        e=Object.assign(Error(UNCERTAIN),{code,failure:{code,message:UNCERTAIN}})
      }
      failure ??= e; cleanup(); wake?.()
    }
    function abort() { fail(signal.reason || Error('Отменено')) }
    function touch() {
      clearTimeout(timer)
      timer = setTimeout(()=>{
        job?.record({kind:'error',failure:{code:'TIMEOUT'}})
        fail(Error(ERRORS.timeout))
      },timeout)
    }
    function push(msg) {
      if (failure || done) return
      if (msg.op === 'error') {
        if (msg.code==='timeout') job?.record({kind:'error',failure:{code:'TIMEOUT'}})
        return fail(Error(Object.hasOwn(ERRORS,msg.code) ? ERRORS[msg.code] : ERRORS.failed))
      }
      if (op === 'stream' ? msg.op !== 'chunk' || !types.has(msg.chunk?.type) : msg.op !== op || (op==='catalog' ? !Array.isArray(msg.result) : !msg.result || typeof msg.result!=='object')) return fail(Error(ERRORS.failed))
      if (op==='catalog') {
        status.features = Array.isArray(msg.features) ? msg.features : []
        limit=msg.limit===LIMIT ? LIMIT : LEGACY
        drain()
      }
      const size = Buffer.byteLength(JSON.stringify(msg))
      if (bytes+size>MAX || buffered+size>TOTAL || queue.length>=8192) return fail(Error(ERRORS.size))
      if (op==='stream' && msg.chunk.type==='finish') {
        const reason=msg.chunk.reason
        job.record(reason)
        // A provider can report a transient error after yielding billable
        // content or a tool call. Keep admission backoff but never replay it.
        const code=reason?.failure?.code
        if (partial && reason?.kind==='error' && (transient.has(code) || ['EMPTY_RESPONSE','REMOTE_PROVIDER','CATALOG_NETWORK','CATALOG_TIMEOUT'].includes(code))) {
          msg.chunk={type:'finish',reason:{kind:'error',failure:{code:'REMOTE_UNCERTAIN',message:UNCERTAIN}}}
        }
      } else if (op==='stream' && partialOutput(msg.chunk)) partial=true
      bytes+=size; buffered+=size
      queue.push({msg,size}); touch(); wake?.()
    }
    pending.set(id,{fail,push})
    signal?.addEventListener('abort',abort,{once:true})
    try {
      await send({id,op,...payload},signal,op==='stream' ? ()=>{submitted=true} : verify)
      if (!failure) touch()
      payload=null
      while (!done) {
        if (!queue.length && !failure) await new Promise(resolve=>{wake=resolve})
        if (failure) throw failure
        const {msg,size} = queue.shift(); bytes-=size; buffered-=size
        done = op !== 'stream' || msg.chunk.type === 'finish'
        if (done) cleanup()
        yield op !== 'stream' ? msg.result : msg.chunk
      }
    } finally {
      cleanup()
    }
  }
  async function search(input,signal,verify) {
    const payload=searchInput(input),initial=channel,started=Date.now()
    const timeout=AbortSignal.timeout(payload.budgetMs)
    const stop=signal?AbortSignal.any([signal,timeout]):timeout
    if (closed || !channel) throw issue('OFFLINE')
    if (!status.features?.includes(feature)) throw issue('OLD_GATEWAY')
    let job
    try {
      job=await acquire(stop,131072,payload.budgetMs,{account:payload.account,heavy:false,lead:false,search:true})
      if (initial!==channel) throw issue('OFFLINE')
      payload.budgetMs-=Math.max(0,Date.now()-started)
      if (payload.budgetMs<=0) throw issue('TIMEOUT')
      for await (const response of call('search',payload,job.signal,undefined,verify)) {
        if (response.error!==undefined) throw issue(response.error)
        return searchOutput(response,payload.maxResults)
      }
      throw issue('FAILED')
    } catch (e) {
      throw issue(initial!==channel?'OFFLINE':e?.message===ERRORS.wait?'TIMEOUT':safeCode(e,stop))
    } finally {job?.release()}
  }
  async function single(op,payload,signal) {
    // Catalog lookup can be part of a generation's mandatory preflight.
    const job=await acquire(signal,4096,op==='catalog'?120000:30000)
    try { for await (const result of call(op,payload,job.signal)) return result }
    finally { job.release() }
  }
  async function ping(signal) {
    if (!status.features?.includes('ping')) return false
    for await (const response of call('ping',{},signal)) {
      if (response.ok!==true) throw Error(OFFLINE)
      return true
    }
    throw Error(OFFLINE)
  }
  async function prepare(options,signal) {
    const packed=await packAttachments(ctx,options.messages,signal)
    signal.throwIfAborted()
    const payload={options:request({...options,messages:packed.messages}),attachments:packed.attachments}
    if (packed.attachments?.length && !status.features?.includes('parts')) throw Error('Для вложений обновите шлюз до 1.2.0.')
    const json=JSON.stringify(payload)
    const size=Buffer.byteLength(json)
    if (size>TOTAL) throw Error(ERRORS.size)
    if (size<MAX-4096 && (size<PART || !status.features?.includes('parts'))) return payload
    if (!status.features?.includes('parts')) throw Error(ERRORS.size)
    return upload(Buffer.from(json),signal)
  }
  async function upload(bytes,signal) {
    const key=randomUUID(), start=channel
    try {
      for (let offset=0;offset<bytes.length;offset+=PART) {
        if (start!==channel) throw Error(OFFLINE)
        const index=offset/PART, body=bytes.subarray(offset,offset+PART).toString('base64')
        for await (const ack of call('part',{key,index,total:bytes.length,body},signal)) if (ack.index!==index) throw Error(ERRORS.failed)
      }
      return {transfer:key}
    } catch (error) {
      if (start===channel) void send({id:randomUUID(),op:'cancel',transfer:key}).catch(()=>{})
      throw error
    }
  }
  return {
    refreshPolicy,exited,ping,search,
    status:labelFor=>({...status,active:mode==='gateway'?activeCount():running.size,queued:waiting.length,limit,
      lanes:snapshotLanes(labelFor),
      heavyActive,heavyQueued:waiting.filter(t=>t.heavy).length,
      ...(mode==='gateway' && {clients:Array.from(clients.values(),c=>({peer:c.peer,active:c.active.size})),diagnostics:structuredClone(diagnostics)})}),close:()=>close(),
    catalog:signal=>single('catalog',{},signal),
    resets:(account,signal)=>single('resets',{account},signal),
    reset:(account,confirmation,signal)=>single('reset',{account,confirmation},signal),
    async *stream(account,options) {
      if (!channel || closed) throw Error(OFFLINE)
      options.signal?.throwIfAborted()
      const {weight,heavy}=estimate(options)
      const queuedAt=Date.now()
      const job=await acquire(options.signal,weight,heavy?600000:120000,{heavy,account,lead:options.chatPriority==='lead'})
      try {
        if (Date.now()-queuedAt>15000 && status.features?.includes('ping')) await ping(job.signal)
        const persistent=options.reasoningEffort==='persistent'
        const session=persistent && options.sessionId ? createHash('sha256').update(options.sessionId).digest('hex') : undefined
        const stepToken=status.features?.includes('steps') && typeof options.stepToken==='string' && /^[a-f0-9]{32}$/.test(options.stepToken) ? options.stepToken : undefined
        yield* call('stream',{account,persistent,session,stepToken,imageOffload:true,...await prepare(options,job.signal)},job.signal,job)
      } finally { job.release() }
    },
  }
}
