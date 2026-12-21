import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'

const scope = new AsyncLocalStorage()
const marker = 'dsh-llm-gateway-image-cache-v1'
const pattern = /^request-([1-9]\d{0,9})-([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/
const defaultRoot = resolve(process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh'), 'llm-tunnel-images-v1')
const failure = () => Object.assign(Error('Isolated image processing unavailable'), {code:'REMOTE_ATTACHMENT'})
const report = () => console.warn('[LLM gateway] Не удалось удалить временный кэш изображения. Повтор при следующем запуске.')

async function realDirectory(path) {
  const stat = await lstat(path)
  return stat.isDirectory() && !stat.isSymbolicLink()
}

// Only our own marked, direct children, never the global DSH attachment root.
async function discard(root, name) {
  const dir = resolve(root, name)
  if (!pattern.test(name) || dirname(dir) !== root || !await realDirectory(root) || !await realDirectory(dir)) return
  const tag = join(dir, '.owner')
  if (!(await lstat(tag)).isFile() || await readFile(tag, 'utf8') !== `${marker}:${name}`) return
  const children = await readdir(dir, {withFileTypes:true})
  if (children.some(e => e.name !== '.owner' && (e.name !== 'request-images' || !e.isDirectory() || e.isSymbolicLink()))) return
  if (children.length>1) await rm(join(dir,'request-images'), {recursive:true, maxRetries:3})
  await rm(tag)
  await rmdir(dir)
}

export async function sweep(root=defaultRoot) {
  try {
    if (!await realDirectory(root)) return
    for (const name of await readdir(root)) {
      const match = pattern.exec(name)
      if (!match) continue
      // Other profiles/processes can be busy, even during long Persistent calls.
      try { process.kill(Number(match[1]), 0); continue }
      catch (error) { if (error.code !== 'ESRCH') continue }
      await discard(root,name).catch(report)
    }
  } catch (error) { if (error.code !== 'ENOENT') report() }
}

// PiAI reads via the mounted service, not via a per-call store parameter.
// Interpose reads only on that instance, only for the lifetime of image calls.
// No prototype, mutable root, save method or global DSH configuration changes.
const leases = new WeakMap()
// Bound native encoders even when a provider reads the entire history in parallel.
let running = 0
const queue = []
async function encode(signal, task) {
  if (running >= 2) await new Promise(resolve=>queue.push(resolve))
  else running++
  try { signal?.throwIfAborted(); return await task() }
  finally { if (queue.length) queue.shift()(); else running-- }
}
function lease(store) {
  const names = ['readImage','readImageRequest','imageHostPath']
  const descriptor = key => Object.getOwnPropertyDescriptor(store,key)?.value
  const existing = leases.get(descriptor('readImageRequest'))
  if (existing) {
    if (!names.every(key => descriptor(key) === existing.methods[key])) throw failure()
    existing.count++
    return existing.release
  }
  const methods = {}, entry = {count:1,methods,release}
  function release() {
    if (--entry.count) return
    for (const key of Object.keys(methods)) if (descriptor(key) === methods[key]) delete store[key]
    if (methods.readImageRequest) leases.delete(methods.readImageRequest)
  }
  try {
    for (const key of names) {
      if (Object.hasOwn(store,key)) throw failure()
      const original = Object.getPrototypeOf(store)[key]
      if (typeof original !== 'function') throw failure()
      methods[key] = function(ref,...rest) {
        const job = scope.getStore()
        if (!job || !job.images.has(ref?.attachmentId)) return original.call(this,ref,...rest)
        if (job.closed) throw failure()
        const image = job.images.get(ref.attachmentId)
        if (key === 'imageHostPath') return undefined
        if (key === 'readImage') { rest[0]?.throwIfAborted(); return Promise.resolve({...image,ref}) }
        return job.variant({...image,ref},...rest)
      }
      Object.defineProperty(store,key,{value:methods[key],writable:true,configurable:true})
    }
    leases.set(methods.readImageRequest,entry)
    return release
  } catch (error) { release(); throw error }
}

export async function withImages(ctx,signal,dispatch,root=defaultRoot) {
  const store = ctx.attachments
  const api = await ctx.loader.import('@deepseek-ai/dsh-attachment-local').catch(()=>null)
  if (!api?.prepareImageFile || !api.readRequestImageFile || !store.normalizationPolicy || !store.imageLimits) throw failure()
  signal.throwIfAborted()
  await mkdir(root,{recursive:true,mode:0o700})
  if (!await realDirectory(root)) throw failure()
  const name = `request-${process.pid}-${randomUUID()}`, dir = join(root,name)
  await mkdir(dir,{mode:0o700})
  await writeFile(join(dir,'.owner'),`${marker}:${name}`,{flag:'wx',mode:0o600})
  const images = new Map(), pending = new Set()
  const job = {images,closed:false,variant(image,target,abort) {
    const policy = store.requestImageResizePolicy ?? {minShrinkFactor:1.1,byteHeadroom:0.95}
    const op = encode(signal,()=>api.readRequestImageFile(dir,image,target,policy,abort ?? signal))
    pending.add(op)
    const settled = () => pending.delete(op)
    op.then(settled,settled)
    return op
  }}
  const attachments = {imageLimits:store.imageLimits, async saveImages(inputs) {
    const refs=[]
    for (const input of inputs) {
      signal.throwIfAborted()
      const image = await encode(signal,()=>api.prepareImageFile(input,store.imageLimits,store.normalizationPolicy))
      images.set(image.ref.attachmentId,image)
      refs.push(image.ref)
    }
    return refs
  }}
  let release
  try {
    release=lease(store)
    return await scope.run(job,()=>dispatch({attachments}))
  } finally {
    job.closed=true
    await Promise.allSettled([...pending])
    images.clear()
    release?.()
    await discard(root,name).catch(report)
  }
}
