import { spawn } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { packAttachments, unpackAttachments } from './attachments.mjs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const MAX = 16 * 1024 * 1024 - 1024
const PART = 3 * 1024 * 1024, TOTAL = 160 * 1024 * 1024
const LIMIT = 32, LEGACY = 8, QUEUE = 128
const confirmationValid = value => ['begin','advance','cancel','consume'].includes(value?.action) && typeof value.token === 'string' && /^[a-f0-9]{64}$/.test(value.token)
const OFFLINE = 'Нет связи с удалённым шлюзом. Запрос не повторён.'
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
function request(options, resolve) {
  if (!options || typeof options.model !== 'string' || !options.model || !Array.isArray(options.messages)) throw Error('failed')
  const out = Object.fromEntries(fields.filter(k => Object.hasOwn(options,k)).map(k => [k,options[k]]))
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
}
function category(raw,status,fallback) {
  const code=typeof raw?.code==='string' ? raw.code : ''
  if (code==='CONTEXT_WINDOW_EXCEEDED' || code==='QUOTA' || code==='ABORTED') return code
  if (code==='insufficient_quota') return 'QUOTA'
  if (status===401 || status===403) return 'AUTH'
  if (status===413) return 'REQUEST_TOO_LARGE'
  if (status===429) return 'RATE_LIMIT'
  if (status===408 || status===504) return 'TIMEOUT'
  if (status>=500) return 'SERVER'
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
  if (code==='ETIMEDOUT' || code==='UND_ERR_CONNECT_TIMEOUT') return 'TIMEOUT'
  if (['ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','UND_ERR_SOCKET'].includes(code)) return 'TRANSPORT'
  return code==='PI_AI_ERROR' ? code : fallback
}
export function safeFailure(raw,kind='error',fallback='REMOTE_UNCLASSIFIED') {
  const status=Number.isInteger(raw?.status) && raw.status>=400 && raw.status<=599 ? raw.status : undefined
  const code=kind==='aborted' ? 'ABORTED' : category(raw,status,fallback)
  const delay=raw?.providerRetryAfterMs
  const retry=Number.isFinite(delay) && delay>0 && delay<=2147483647 ? Math.ceil(delay) : undefined
  const message=`${reasons[code]}${status ? ` HTTP ${status}.` : ''}${retry ? ` Пауза провайдера: ${Math.ceil(retry/1000)} с.` : ''}`
  return {code,message,...(status && {status}),...(retry && {providerRetryAfterMs:retry})}
}

function finish(chunk, cache, account) {
  const {kind,failure} = chunk.reason
  if (kind === 'aborted' || kind === 'error') {
    return {type:'finish',reason:{kind,failure:safeFailure(failure,kind)}}
  }
  if (!['stop','tool-calls','max-tokens'].includes(kind)) throw Error('failed')
  return {type:'finish',reason:{kind},replayState:chunk.replayState && cache.put(chunk.replayState,account)}
}

export function createBridge(ctx, {mode,peer='',providers}, launch = spawn) {
  if (!['gateway','remote'].includes(mode)) throw Error('Неизвестный режим')
  const status = {state:'starting',ip:'',url:'',message:''}
  const diagnostics={completed:0,failed:0,errors:[]}
  const pending = new Map(), active = new Map(), cache = replayCache()
  const waiting = [], running = new Set(), heavySlots=new Map()
  let heavyActive=0
  let limit = mode === 'gateway' ? LIMIT : LEGACY, budget = 0, buffered = 0
  // FIFO applies to logical jobs, not each individual fragment. Never queue a
  // continuation behind its own job, or pre-pack a burst of 32 large images.
  function drain() {
    while (channel && !closed && waiting.length && running.size<limit) {
      // Oldest eligible job. Skip saturated image lanes but preserve byte
      // reservation priority so a large request cannot starve forever.
      const index=waiting.findIndex(t=>!t.heavy || (heavyActive<4 && (heavySlots.get(t.account)??0)<2))
      if (index<0 || waiting[index].weight+budget>TOTAL) break
      const [ticket]=waiting.splice(index,1)
      if (ticket.heavy) {
        heavyActive++
        heavySlots.set(ticket.account,(heavySlots.get(ticket.account)??0)+1)
      }
      ticket.detach()
      const ctrl = new AbortController()
      const cancel = () => ctrl.abort(ticket.signal.reason)
      ticket.signal?.addEventListener('abort',cancel,{once:true})
      running.add(ctrl); budget+=ticket.weight
      ticket.resolve({signal:ctrl.signal,release() {
        ticket.signal?.removeEventListener('abort',cancel)
        if (running.delete(ctrl)) {
          budget-=ticket.weight
          if (ticket.heavy) {
            heavyActive--
            const count=heavySlots.get(ticket.account)-1
            if (count) heavySlots.set(ticket.account,count)
            else heavySlots.delete(ticket.account)
          }
          drain()
        }
      }})
    }
  }
  function acquire(signal, weight, timeout, heavy=false, account) {
    signal?.throwIfAborted()
    if (mode!=='remote' || !channel || closed) throw Error(OFFLINE)
    if (waiting.length>=QUEUE) throw Error(ERRORS.full)
    return new Promise((resolve,reject)=>{
      const abort=()=>ticket.fail(signal.reason)
      const timer=setTimeout(()=>ticket.fail(Error(ERRORS.wait)),timeout)
      const ticket={signal,weight,heavy,account,resolve,
        detach(){ clearTimeout(timer); signal?.removeEventListener('abort',abort) },
        fail(error) {
          const index=waiting.indexOf(ticket)
          if (index<0) return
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
  function appendPart({key,index,total,body}) {
    if (typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key) || !Number.isSafeInteger(index) || index < 0 ||
        !Number.isSafeInteger(total) || total < 1 || total > TOTAL || typeof body !== 'string' || body.length>PART*4/3) throw Error('failed')
    const buf=Buffer.from(body,'base64')
    if (!buf.length || buf.length!==Math.min(PART,total-index*PART)) throw Error('failed')
    if (!index && !uploads.has(key)) {
      if (uploads.size>=LIMIT || total+reserved>TOTAL) throw Error('busy')
      uploads.set(key,{parts:[],total}); reserved+=total
    }
    const u=uploads.get(key)
    if (u?.total!==total || index!==u.parts.length) throw Error('failed')
    u.parts.push(buf); clearTimeout(u.timer); u.timer=setTimeout(()=>release(key),90000); u.timer.unref()
    return {index}
  }
  let channel = '', closed = false
  const exe = fileURLToPath(new URL('./dsh-llm-tunnel.exe',import.meta.url))
  const env = {...process.env}
  for (const key of Object.keys(env)) {
    if (!/^(systemroot|windir|path|temp|tmp|localappdata|appdata|userprofile|programdata|homedrive|homepath|computername|username)$/i.test(key)) delete env[key]
  }
  const dir = join(process.env.DSH_PROFILE_DIR || join(homedir(),'.dsh'), 'llm-tunnel-state',mode)
  const proc = launch(exe, [], {windowsHide:true,stdio:['pipe','pipe','ignore'],env})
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
        if (closed || channel!==item.channel) throw Error(OFFLINE)
        item.signal?.throwIfAborted()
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
  async function send(data,signal) {
    if (!channel || closed) throw Error(OFFLINE)
    signal?.throwIfAborted()
    const frame={channel,data:{v:1,...data}}
    if (!paused) return write(frame)
    if (outgoing.length>=QUEUE) throw Error(ERRORS.busy)
    return new Promise((resolve,reject)=>{
      const abort=()=>{
        const index=outgoing.indexOf(item)
        if (index>=0) outgoing.splice(index,1)
        reject(signal.reason)
      }
      const item={channel,signal,frame,resolve,reject,detach:()=>signal?.removeEventListener('abort',abort)}
      signal?.addEventListener('abort',abort,{once:true}); outgoing.push(item)
    })
  }
  function disconnect() {
    channel = ''
    status.epoch=(status.epoch??0)+1
    status.features = []
    for (const item of outgoing.splice(0)) { item.detach(); item.reject(Error(OFFLINE)) }
    if (mode==='remote') limit=LEGACY
    for (const ticket of waiting.slice()) ticket.fail(Error(OFFLINE))
    for (const job of running) job.abort(Error(OFFLINE))
    running.clear(); budget=0; heavySlots.clear(); heavyActive=0
    for (const key of uploads.keys()) release(key)
    for (const p of pending.values()) p.fail(Error(OFFLINE))
    for (const controller of active.values()) controller.abort()
    active.clear()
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
    const killer = setTimeout(()=>{if (proc.exitCode == null) proc.kill()},3000)
    killer.unref()
    proc.once('exit',()=>clearTimeout(killer))
  }
  async function serve(msg,frameBytes) {
    const {id,op,account,options} = msg
    if (op === 'cancel') {
      active.get(id)?.abort(); active.delete(id)
      if (msg.transfer) release(msg.transfer)
      return
    }
    if (active.has(id) || !['catalog','stream','part','resets','reset'].includes(op)) return
    if (active.size >= LIMIT) return send({id,op:'error',code:'busy'})
    const ctrl = new AbortController()
    const {signal} = ctrl
    active.set(id,ctrl)
    const started=Date.now()
    let messageCount=0,imageCount=0,stage='request',requestBytes=0
    function failureFrame(failure,kind='error') {
      const ref=randomUUID().slice(0,8), time=Date.now()
      diagnostics.failed++
      diagnostics.errors.unshift({ref,time,stage,ms:time-started,messageCount,imageCount,requestBytes,code:failure.code,status:failure.status})
      if (diagnostics.errors.length>32) diagnostics.errors.pop()
      const message=`${failure.message} [${failure.code} · ${ref}]`
      return {id,op:'chunk',chunk:{type:'finish',reason:{kind,failure:{...failure,message}}}}
    }
    const timer = setTimeout(()=>{
      if (signal.aborted) return
      ctrl.abort()
      active.delete(id)
      void send(op==='stream' ? failureFrame(safeFailure({code:'GATEWAY_TIMEOUT'})) : {id,op:'error',code:'timeout'}).catch(()=>{})
    },op !== 'stream' ? 44000 : msg.persistent ? 86400000 : 1800000)
    try {
      if (op === 'catalog') {
        const result = await providers.catalog()
        if (!signal.aborted) await send({id,op:'catalog',result,features:['parts','reset'],limit:LIMIT},signal)
        return
      }
      if (op === 'part') { await send({id,op,result:appendPart(msg)},signal); return }
      if (typeof account !== 'string' || !account.length || account.length>512) throw Error('failed')
      if (op==='resets' || op==='reset') {
        if (!/^chatgpt:[a-zA-Z0-9_-]{1,160}$/.test(account) || (op==='reset' && !confirmationValid(msg.confirmation))) throw Error('failed')
        const result = op==='resets' ? await providers.resets(account,signal) : await providers.reset(account,msg.confirmation,signal)
        if (!signal.aborted) await send({id,op,result},signal)
        return
      }
      let payload = msg
      if (msg.transfer) {
        const u=uploads.get(msg.transfer)
        if (!u || u.parts.length!==Math.ceil(u.total/PART)) throw Error('failed')
        release(msg.transfer)
        requestBytes=u.total
        payload=JSON.parse(Buffer.concat(u.parts,u.total).toString('utf8'))
      } else requestBytes=frameBytes
      const args = request(payload.options, key=>cache.get(key,account))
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
        for await (const chunk of providers.stream(account,{...args,signal})) {
          if (signal.aborted) return
          if (!types.has(chunk.type)) throw Error('failed')
          if (chunk.type === 'finish') return finish(chunk,cache,account)
          await send({id,op:'chunk',chunk},signal)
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
        const failed=end.reason.kind==='error' || end.reason.kind==='aborted'
        const frame=failed ? failureFrame(end.reason.failure,end.reason.kind) : {id,op:'chunk',chunk:end}
        stage='delivery'
        await send(frame,signal)
        if (!failed) diagnostics.completed++
      }
    } catch (e) {
      if (op==='stream' && !signal.aborted && stage!=='request' && stage!=='delivery' && e?.message!==ERRORS.size) {
        const failure=safeFailure(e,'error',stage==='provider'?'GATEWAY_STREAM':'REMOTE_ATTACHMENT')
        await send(failureFrame(failure),signal).catch(()=>{})
        return
      }
      if (!signal.aborted) await send({id,op:'error',code:e?.code==='REMOTE_ATTACHMENT'?'attachment':e?.message === ERRORS.size ? 'size':'failed'},signal).catch(()=>{})
    } finally {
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
            if (!peer || !frame.channel) throw Error()
            disconnect(); channel = frame.channel; break
          case 'disconnected': case 'error': disconnect(); status.url=''; break
          default: return
        }
        status.state = frame.event
        status.message = frame.event === 'error' ? 'Ошибка tsnet. Проверьте сеть и адрес узла.' : ''
        return
      }
      if (!channel || frame.channel !== channel) return
      const msg = frame.data
      if (msg?.v !== 1 || typeof msg.id !== 'string' || !/^[a-f0-9-]{36}$/.test(msg.id)) return
      if (mode === 'gateway') serve(msg,frameBytes).catch(()=>{if (channel===frame.channel) close(true)})
      else pending.get(msg.id)?.push(msg)
    } catch { close(true) }
  }
  for (const s of [proc,proc.stdin,proc.stdout]) s.on('error',()=>close(true))
  proc.once('exit',()=>close(true))
  const lines = createInterface({input:proc.stdout,crlfDelay:Infinity})
  lines.on('line',receive).on('error',()=>close(true)).on('close',()=>close(true))
  write({mode,peer,dir})

  async function* call(op, payload, signal, releaseSlot) {
    if (mode !== 'remote' || !channel || closed) throw Error(OFFLINE)
    signal?.throwIfAborted()
    const id = randomUUID(), initial = channel, queue = []
    const timeout=op !== 'stream' ? 45000 : payload.persistent ? 86400000 : 300000
    const transfer=payload.transfer
    let failure, wake, timer, bytes=0, done=false
    // A caller can pause at a yield indefinitely. Cancellation, disconnect and
    // timeout must not need a subsequent next() to release the server slot.
    function cleanup() {
      if (!pending.delete(id)) return
      clearTimeout(timer); buffered-=bytes; bytes=queue.length=0
      signal?.removeEventListener('abort',abort)
      if (!done && initial === channel) void send({id,op:'cancel',transfer}).catch(()=>{})
      releaseSlot?.()
    }
    function fail(e) { failure ??= e; cleanup(); wake?.() }
    function abort() { fail(signal.reason || Error('Отменено')) }
    function touch() {
      clearTimeout(timer)
      timer = setTimeout(()=>fail(Error(ERRORS.timeout)),timeout)
    }
    function push(msg) {
      if (failure || done) return
      if (msg.op === 'error') return fail(Error(Object.hasOwn(ERRORS,msg.code) ? ERRORS[msg.code] : ERRORS.failed))
      if (op === 'stream' ? msg.op !== 'chunk' || !types.has(msg.chunk?.type) : msg.op !== op || (op==='catalog' ? !Array.isArray(msg.result) : !msg.result || typeof msg.result!=='object')) return fail(Error(ERRORS.failed))
      if (op==='catalog') {
        status.features = Array.isArray(msg.features) ? msg.features : []
        limit=msg.limit===LIMIT ? LIMIT : LEGACY
        drain()
      }
      const size = Buffer.byteLength(JSON.stringify(msg))
      if (bytes+size>MAX || buffered+size>TOTAL || queue.length>=8192) return fail(Error(ERRORS.size))
      bytes+=size; buffered+=size
      queue.push({msg,size}); touch(); wake?.()
    }
    pending.set(id,{fail,push})
    signal?.addEventListener('abort',abort,{once:true})
    try {
      await send({id,op,...payload},signal)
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
  async function single(op,payload,signal) {
    // Catalog lookup can be part of a generation's mandatory preflight.
    const job=await acquire(signal,4096,op==='catalog'?120000:30000)
    try { for await (const result of call(op,payload,job.signal)) return result }
    finally { job.release() }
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
    status:()=>({...status,active:mode==='gateway'?active.size:running.size,queued:waiting.length,limit,
      heavyActive,heavyQueued:waiting.filter(t=>t.heavy).length,
      ...(mode==='gateway' && {diagnostics:structuredClone(diagnostics)})}),close:()=>close(),
    catalog:signal=>single('catalog',{},signal),
    resets:(account,signal)=>single('resets',{account},signal),
    reset:(account,confirmation,signal)=>single('reset',{account,confirmation},signal),
    async *stream(account,options) {
      if (!channel || closed) throw Error(OFFLINE)
      options.signal?.throwIfAborted()
      const {weight,heavy}=estimate(options)
      const job=await acquire(options.signal,weight,heavy?600000:120000,heavy,account)
      try {
        const persistent=options.reasoningEffort==='persistent'
        const session=persistent && options.sessionId ? createHash('sha256').update(options.sessionId).digest('hex') : undefined
        yield* call('stream',{account,persistent,session,...await prepare(options,job.signal)},job.signal,job.release)
      } finally { job.release() }
    },
  }
}
