import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const MAX = 16 * 1024 * 1024 - 1024
const OFFLINE = 'Нет связи с удалённым шлюзом. Запрос не повторён.'
const ERRORS = {
  busy: 'Шлюз занят. Повторите позже.',
  failed: 'Шлюз отклонил запрос. Проверьте аккаунт и модель.',
  timeout: 'Превышено время ожидания ответа шлюза.',
  size: 'Сообщение превышает допустимый размер канала.',
  attachment: 'Удалённая передача вложений не поддерживается.',
}
const fields = ['model','reasoningEffort','messages','system','tools','toolHistory','temperature','maxTokens','stop','purpose']
const types = new Set(['block-start','text-delta','reasoning-delta','tool-call-delta','block-end','usage','finish'])
function request(options, resolve) {
  if (!options || typeof options.model !== 'string' || !options.model || !Array.isArray(options.messages)) throw Error('failed')
  const out = Object.fromEntries(fields.filter(k => Object.hasOwn(options,k)).map(k => [k,options[k]]))
  out.messages = out.messages.map(m => {
    if (!Array.isArray(m.content)) throw Error('failed')
    for (const b of m.content) {
      if (b.type === 'image' || b.type === 'file' || b.attachment) throw Error(ERRORS.attachment)
    }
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
    if (active.has(id) || !['catalog','stream'].includes(op)) return
    if (active.size >= 8) return send({id,op:'error',code:'busy'})
    const ctrl = new AbortController()
    const {signal} = ctrl
    active.set(id,ctrl)
    const timer = setTimeout(()=>{
      if (signal.aborted) return
      ctrl.abort()
      try { send({id,op:'error',code:'timeout'}) } catch { close(true) }
    },op === 'catalog' ? 44000 : 1800000)
    try {
      if (op === 'catalog') {
        const result = await providers.catalog()
        if (!signal.aborted) send({id,op:'catalog',result})
        return
      }
      if (typeof account !== 'string' || !account.length || account.length>512) throw Error('failed')
      const args = request(options, key=>cache.get(key,account))
      for await (const chunk of providers.stream(account,{...args,signal})) {
        if (signal.aborted) return
        if (!types.has(chunk.type)) throw Error('failed')
        const done = chunk.type === 'finish'
        send({id,op:'chunk',chunk:done ? finish(chunk,cache,account) : chunk})
        if (done) return
      }
      throw Error('Missing finish')
    } catch (e) {
      if (!signal.aborted) send({id,op:'error',code:e?.message === ERRORS.size ? 'size':'failed'})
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
      timer = setTimeout(()=>fail(Error(ERRORS.timeout)),op === 'catalog' ? 45000 : 300000)
    }
    function push(msg) {
      if (failure || done) return
      if (msg.op === 'error') return fail(Error(Object.hasOwn(ERRORS,msg.code) ? ERRORS[msg.code] : ERRORS.failed))
      if (op === 'stream' ? msg.op !== 'chunk' || !types.has(msg.chunk?.type) : msg.op !== 'catalog' || !Array.isArray(msg.result)) return fail(Error(ERRORS.failed))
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
        done = op === 'catalog' || msg.chunk.type === 'finish'
        yield op === 'catalog' ? msg.result : msg.chunk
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
    async *stream(account,options) { yield* call('stream',{account,options:request(options)},options.signal) },
  }
}
