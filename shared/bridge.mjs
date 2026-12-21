import { spawn } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { packAttachments, unpackAttachments } from './attachments.mjs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const MAX = 16 * 1024 * 1024 - 1024
const PART = 3 * 1024 * 1024, TOTAL = 160 * 1024 * 1024
const confirmationValid = value => ['begin','advance','cancel','consume'].includes(value?.action) && typeof value.token === 'string' && /^[a-f0-9]{64}$/.test(value.token)
const OFFLINE = 'Нет связи с удалённым шлюзом. Запрос не повторён.'
const ERRORS = {
  busy: 'Шлюз занят. Повторите позже.',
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

function finish(chunk, cache, account) {
  const {kind,failure} = chunk.reason
  if (kind === 'aborted' || kind === 'error') {
    const status = Number.isInteger(failure?.status) ? failure.status : undefined
    return {type:'finish',reason:{kind,failure:{code:'REMOTE_PROVIDER', status,
      message:kind === 'aborted' ? 'Генерация остановлена' : `Ошибка провайдера${status ? ` (${status})` : ''}`}}}
  }
  if (!['stop','tool-calls','max-tokens'].includes(kind)) throw Error('failed')
  return {type:'finish',reason:{kind},replayState:chunk.replayState && cache.put(chunk.replayState,account)}
}

export function createBridge(ctx, {mode,peer='',providers}, launch = spawn) {
  if (!['gateway','remote'].includes(mode)) throw Error('Неизвестный режим')
  const status = {state:'starting',ip:'',url:'',message:''}
  const pending = new Map(), active = new Map(), cache = replayCache()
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
      if (uploads.size>=8 || total+reserved>TOTAL) throw Error('busy')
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
  function write(obj) {
    const line = JSON.stringify(obj)+'\n'
    if (Buffer.byteLength(line) > MAX) throw Error(ERRORS.size)
    if (proc.stdin.destroyed || proc.stdin.writableLength > MAX) throw Error(OFFLINE)
    proc.stdin.write(line)
  }
  function send(data) {
    if (!channel || closed) throw Error(OFFLINE)
    write({channel,data:{v:1,...data}})
  }
  function disconnect() {
    channel = ''
    status.features = []
    for (const key of uploads.keys()) release(key)
    for (const p of pending.values()) p.fail(Error(OFFLINE))
    for (const controller of active.values()) controller.abort()
  }
  function close(error = false) {
    if (closed) return
    closed = true
    disconnect()
    status.state = error ? 'error' : 'closed'
    status.url = ''
    if (error && !status.message) status.message = 'Сетевой модуль не запущен или завершился.'
    proc.stdin.end()
    const killer = setTimeout(()=>{if (proc.exitCode == null) proc.kill()},3000)
    killer.unref()
    proc.once('exit',()=>clearTimeout(killer))
  }
  async function serve(msg) {
    const {id,op,account,options} = msg
    if (op === 'cancel') return active.get(id)?.abort()
    if (active.has(id) || !['catalog','stream','part','resets','reset'].includes(op)) return
    if (active.size >= 8) return send({id,op:'error',code:'busy'})
    const ctrl = new AbortController()
    const {signal} = ctrl
    active.set(id,ctrl)
    const timer = setTimeout(()=>{
      if (signal.aborted) return
      ctrl.abort()
      try { send({id,op:'error',code:'timeout'}) } catch { close(true) }
    },op !== 'stream' ? 44000 : msg.persistent ? 86400000 : 1800000)
    try {
      if (op === 'catalog') {
        const result = await providers.catalog()
        if (!signal.aborted) send({id,op:'catalog',result,features:['parts','reset']})
        return
      }
      if (op === 'part') return send({id,op,result:appendPart(msg)})
      if (typeof account !== 'string' || !account.length || account.length>512) throw Error('failed')
      if (op==='resets' || op==='reset') {
        if (!/^chatgpt:[a-zA-Z0-9_-]{1,160}$/.test(account) || (op==='reset' && !confirmationValid(msg.confirmation))) throw Error('failed')
        const result = op==='resets' ? await providers.resets(account,signal) : await providers.reset(account,msg.confirmation,signal)
        if (!signal.aborted) send({id,op,result})
        return
      }
      let payload = msg
      if (msg.transfer) {
        const u=uploads.get(msg.transfer)
        if (!u || u.parts.length!==Math.ceil(u.total/PART)) throw Error('failed')
        release(msg.transfer)
        payload=JSON.parse(Buffer.concat(u.parts,u.total).toString('utf8'))
      }
      const args = request(payload.options, key=>cache.get(key,account))
      if (Boolean(msg.persistent)!==(args.reasoningEffort==='persistent')) throw Error('failed')
      if (msg.persistent && typeof msg.session==='string' && /^[a-f0-9]{64}$/.test(msg.session)) args.sessionId=msg.session
      async function dispatch(imageContext) {
        args.messages=await unpackAttachments(imageContext,args.messages,payload.attachments,signal)
        signal.throwIfAborted()
        for await (const chunk of providers.stream(account,{...args,signal})) {
          if (signal.aborted) return
          if (!types.has(chunk.type)) throw Error('failed')
          if (chunk.type === 'finish') return finish(chunk,cache,account)
          send({id,op:'chunk',chunk})
        }
        throw Error('Missing finish')
      }
      let end
      if (payload.attachments?.some(a=>a?.type==='image')) {
        await providers.validateMedia(account,args.model,signal)
        end=await providers.withImages(signal,dispatch)
      } else end=await dispatch({})
      if (!signal.aborted) send({id,op:'chunk',chunk:end})
    } catch (e) {
      if (!signal.aborted) send({id,op:'error',code:e?.code==='REMOTE_ATTACHMENT'?'attachment':e?.message === ERRORS.size ? 'size':'failed'})
    } finally {
      clearTimeout(timer)
      active.delete(id)
    }
  }
  function receive(line) {
    if (closed) return
    try {
      if (Buffer.byteLength(line)>MAX+1024) throw Error()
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
      if (mode === 'gateway') serve(msg).catch(()=>close(true))
      else pending.get(msg.id)?.push(msg)
    } catch { close(true) }
  }
  for (const s of [proc,proc.stdin,proc.stdout]) s.on('error',()=>close(true))
  proc.once('exit',()=>close(true))
  const lines = createInterface({input:proc.stdout,crlfDelay:Infinity})
  lines.on('line',receive).on('error',()=>close(true)).on('close',()=>close(true))
  write({mode,peer,dir})

  async function* call(op, payload, signal) {
    if (mode !== 'remote' || !channel || closed) throw Error(OFFLINE)
    signal?.throwIfAborted()
    if (pending.size >= 8) throw Error(ERRORS.busy)
    const id = randomUUID(), initial = channel, queue = []
    let failure, wake, timer, bytes=0, done=false
    function fail(e) { failure ??= e; wake?.() }
    function abort() { fail(signal.reason || Error('Отменено')) }
    function touch() {
      clearTimeout(timer)
      timer = setTimeout(()=>fail(Error(ERRORS.timeout)),op !== 'stream' ? 45000 : payload.persistent ? 86400000 : 300000)
    }
    function push(msg) {
      if (failure || done) return
      if (msg.op === 'error') return fail(Error(Object.hasOwn(ERRORS,msg.code) ? ERRORS[msg.code] : ERRORS.failed))
      if (op === 'stream' ? msg.op !== 'chunk' || !types.has(msg.chunk?.type) : msg.op !== op || (op==='catalog' ? !Array.isArray(msg.result) : !msg.result || typeof msg.result!=='object')) return fail(Error(ERRORS.failed))
      if (op==='catalog') status.features = Array.isArray(msg.features) ? msg.features : []
      const size = Buffer.byteLength(JSON.stringify(msg))
      if ((bytes+=size)>MAX || queue.length>=8192) return fail(Error(ERRORS.size))
      queue.push({msg,size}); touch(); wake?.()
    }
    pending.set(id,{fail,push})
    signal?.addEventListener('abort',abort,{once:true})
    try {
      send({id,op,...payload}); touch()
      while (!done) {
        if (!queue.length && !failure) await new Promise(resolve=>{wake=resolve})
        if (failure) throw failure
        const {msg,size} = queue.shift(); bytes-=size
        done = op !== 'stream' || msg.chunk.type === 'finish'
        yield op !== 'stream' ? msg.result : msg.chunk
      }
    } finally {
      pending.delete(id); clearTimeout(timer)
      signal?.removeEventListener('abort',abort)
      if (!done && initial === channel) { try { send({id,op:'cancel'}) } catch {} }
    }
  }
  return {
    status:()=>({...status}),close:()=>close(),
    async catalog(signal) { for await (const accounts of call('catalog',{},signal)) return accounts },
    async resets(account,signal) { for await (const r of call('resets',{account},signal)) return r },
    async reset(account,confirmation,signal) { for await (const r of call('reset',{account,confirmation},signal)) return r },
    async *stream(account,options) {
      const {signal}=options, start=channel
      if (!start) throw Error(OFFLINE)
      const packed=await packAttachments(ctx,options.messages,signal)
      const persistent=options.reasoningEffort==='persistent'
      const session=persistent && options.sessionId ? createHash('sha256').update(options.sessionId).digest('hex') : undefined
      const payload={options:request({...options,messages:packed.messages}),attachments:packed.attachments}
      if (start!==channel) throw Error(OFFLINE)
      if (packed.attachments?.length && !status.features?.includes('parts')) throw Error('Для вложений обновите шлюз до 1.2.0.')
      const bytes=Buffer.from(JSON.stringify(payload))
      if (bytes.length>TOTAL) throw Error(ERRORS.size)
      if (bytes.length<MAX-4096) return yield* call('stream',{account,...payload,persistent,session},signal)
      if (!status.features?.includes('parts')) throw Error(ERRORS.size)
      const key=randomUUID()
      for (let offset=0;offset<bytes.length;offset+=PART) {
        if (start!==channel) throw Error(OFFLINE)
        const index=offset/PART, body=bytes.subarray(offset,offset+PART).toString('base64')
        for await (const ack of call('part',{key,index,total:bytes.length,body},signal)) if (ack.index!==index) throw Error(ERRORS.failed)
      }
      if (start!==channel) throw Error(OFFLINE)
      yield* call('stream',{account,transfer:key,persistent,session},signal)
    },
  }
}
