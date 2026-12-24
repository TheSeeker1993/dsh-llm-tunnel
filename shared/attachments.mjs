// Host-only code. Never treat a message string, a filename, or a peer's
// attachment id as authority to read a local object. Only the sending DSH
// resolves an admitted ref. The receiving DSH creates its own image refs.
const MiB = 1024 * 1024
const MAX_TOTAL = 96 * MiB, MAX_COUNT = 128, MAX_TEXT = 2 * MiB

// Image-only histories may exceed the tunnel itself before reaching a model.
// Let DSH log the smallest required omission; never strip fresh data silently.
export function excessHistoryImages(messages) {
  const sizes=[]
  let bytes=0
  for (const m of messages) for (const b of m.content) {
    if (b.type!=='image' || b.offloaded===true) continue
    const ref=b.attachment
    if (!['user','tool'].includes(m.role) || !IMAGE_TYPES.has(ref?.mediaType) ||
        !/^sha256:[a-f0-9]{64}$/.test(ref?.attachmentId) || !Number.isSafeInteger(ref.bytes) || ref.bytes<1 || ref.bytes>MAX_TOTAL) return 0
    sizes.push(ref.bytes);bytes+=ref.bytes
  }
  let n=0
  while (sizes.length-n>MAX_COUNT || bytes>MAX_TOTAL) bytes-=sizes[n++]
  return n
}
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const PASSTHROUGH = new Set(['text','reasoning','tool-call','tool-addition','tool-removal'])
const INVALID = 'Некорректное вложение или ссылка на вложение.'
const LIMIT = 'В одном запросе допустимо до 128 вложений и 96 МиБ данных вместе с историей.'
const BINARY = 'Неподдерживаемый файл. Передайте текст или код в UTF-8 либо изображение PNG, JPEG, GIF, WebP.'
const IMAGE = 'Шлюз не принял изображение. Проверьте формат, количество и размер изображений.'

export class AttachmentError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AttachmentError'
    this.code = 'REMOTE_ATTACHMENT'
  }
}
function check(ok, message = INVALID) {
  if (!ok) throw new AttachmentError(message)
}
function safeName(name) {
  check(name === undefined || (typeof name === 'string' && name.length <= 1024))
  const leaf = (name ?? '').split(/[\\/]/).at(-1)
  return [...leaf.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>:"|?*]/gu, '_').trim()]
    .slice(0, 120).join('').trimEnd().replace(/[. ]+$/u,'') || 'attachment'
}
function imageType(data) {
  if (data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'image/png'
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg'
  const head = data.toString('latin1',0,12)
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'image/gif'
  if (head.startsWith('RIFF') && head.endsWith('WEBP') && head.length === 12) return 'image/webp'
}
// For non-native assets mirror DSH's file handle. Use only a mapping from
// the mounted services; the original filename is not a filesystem capability.
function fileHandle(ctx, ref, name) {
  try {
    const host=ctx.attachments.fileHostPath(ref)
    const path=host && ctx.get('fs')?.processPathFromHostPath(host)
    if (typeof path==='string' && path && !/[\x00-\x1f]/.test(path)) return {
      type:'text', text:`[File ${JSON.stringify(name)} (${ref.bytes} bytes). Contents not sent to model. Read-only copy for HOME tools: ${JSON.stringify(path)}. Inspect via local tools if needed; do not execute untrusted files. Copy before modifying.]`
    }
  } catch { /* No path or no mounted filesystem. */ }
}
function textContent(data) {
  check(data.length <= MAX_TEXT, 'Текстовое вложение превышает 2 МиБ. Отправьте нужный фрагмент.')
  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data) }
  catch { throw new AttachmentError(BINARY) }
  check(!/[\x00-\x08\x0b\x0e-\x1f\x7f-\x9f]/.test(text) && !text.startsWith('%PDF-'), BINARY)
  return text
}
function record(obj) { return obj && typeof obj === 'object' && !Array.isArray(obj) }
function exact(obj, keys) {
  check(record(obj) && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k)))
}
function mapBlocks(messages, visit) {
  check(Array.isArray(messages))
  return messages.map(message => {
    check(record(message) && Array.isArray(message.content))
    const content = message.content.map(block => {
      check(record(block))
      if (block.type === 'image' || block.type === 'file') {
        check(message.role === 'user' || message.role === 'tool')
        return visit(block,message)
      }
      check(PASSTHROUGH.has(block.type) && !('attachment' in block) && !('attachmentId' in block))
      return block
    })
    return {...message,content}
  })
}

async function readBytes(store, type, ref, signal) {
  const failed = 'DSH не смог прочитать вложение. Проверьте наличие файла на домашнем ПК.'
  try {
    signal?.throwIfAborted()
    if (type === 'image') {
      const {data} = await store.readImage(ref, signal)
      signal?.throwIfAborted()
      check(data instanceof Uint8Array && data.byteLength === ref.bytes, failed)
      return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    }
    const data = Buffer.alloc(ref.bytes)
    let offset = 0
    // Iterate to EOF even when all expected bytes have arrived: DSH checks
    // the content digest at completion, not at the last yielded chunk.
    for await (const chunk of store.readFileStream(ref,signal)) {
      signal?.throwIfAborted()
      check(chunk instanceof Uint8Array && chunk.byteLength <= data.length - offset, failed)
      data.set(chunk,offset); offset += chunk.byteLength
    }
    signal?.throwIfAborted()
    check(offset === data.length, failed)
    return data
  } catch {
    signal?.throwIfAborted()
    throw new AttachmentError(failed)
  }
}

export async function packAttachments(ctx, messages, signal) {
  signal?.throwIfAborted()
  const pending = [], attachments = []
  let total = 0
  const wire = mapBlocks(messages, block => {
    const ref = block.attachment
    check(record(ref) && typeof ref.attachmentId === 'string' && /^sha256:[a-f0-9]{64}$/.test(ref.attachmentId))
    check(Number.isSafeInteger(ref.bytes) && ref.bytes >= 0)
    if (block.type==='file' && (ref.bytes>MAX_TOTAL-total || (ref.bytes>MAX_TEXT && !/\.(?:png|jpe?g|gif|webp)$/i.test(ref.name)))) {
      const handle=fileHandle(ctx,ref,safeName(ref.name))
      if (handle) return handle
    }
    check((total += ref.bytes) <= MAX_TOTAL && pending.length < MAX_COUNT, LIMIT)
    if (block.type === 'image') check(IMAGE_TYPES.has(ref.mediaType))
    const placeholder = {type:block.type,index:pending.length}
    pending.push({placeholder,ref,name:safeName(ref.name)})
    return placeholder
  })
  for (const {placeholder,ref,name} of pending) {
    const data = await readBytes(ctx.attachments,placeholder.type,ref,signal)
    const mediaType = imageType(data)
    if (placeholder.type === 'image') check(mediaType === ref.mediaType, IMAGE)
    if (mediaType) placeholder.type = 'image'
    else {
      try { textContent(data) }
      catch (error) {
        const handle=fileHandle(ctx,ref,name)
        if (!handle) throw error
        delete placeholder.index
        Object.assign(placeholder,handle)
        continue
      }
    }
    placeholder.index=attachments.length
    attachments.push({...placeholder,name,...(mediaType && {mediaType}),base64:data.toString('base64')})
  }
  return {messages:wire,attachments}
}

export async function unpackAttachments(ctx, messages, attachments = [], signal) {
  signal?.throwIfAborted()
  check(Array.isArray(attachments) && attachments.length <= MAX_COUNT, LIMIT)
  const entries = []
  let total = 0, imageCount = 0, imageBytes = 0, previous
  // One-to-one, ordered correspondence: no aliases, extra payloads, native
  // attachment refs or orphan objects can reach an adapter or the store.
  const output = mapBlocks(messages, (block,message) => {
    exact(block,['type','index'])
    const {index,type} = block
    check(index === entries.length && index < attachments.length)
    const item = attachments[index]
    const keys = ['index','type','name','base64']
    if (type === 'image') keys.push('mediaType')
    exact(item,keys)
    check(item.index === index && item.type === type && typeof item.name === 'string' && safeName(item.name) === item.name)
    const b64 = item.base64
    check(typeof b64 === 'string' && b64.length % 4 === 0)
    const bytes = b64.length / 4 * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)
    check((total += bytes) <= MAX_TOTAL, LIMIT)
    if (type === 'image') {
      check(IMAGE_TYPES.has(item.mediaType), IMAGE)
      if (previous !== message) { previous = message; imageCount = imageBytes = 0 }
      const limits = ctx.attachments?.imageLimits
      check(bytes > 0 && bytes <= (limits?.maxImageBytes ?? 50 * MiB) &&
        ++imageCount <= (limits?.maxImagesPerMessage ?? 20) &&
        (imageBytes += bytes) <= (limits?.maxMessageImageBytes ?? MAX_TOTAL), IMAGE)
    } else check(bytes <= MAX_TEXT, 'Текстовое вложение превышает 2 МиБ.')
    const out = {}
    entries.push({item,out,bytes,message})
    return out
  })
  check(entries.length === attachments.length)
  const batches = new Map()
  for (const {item,out,bytes,message} of entries) {
    signal?.throwIfAborted()
    const {base64,name,mediaType} = item
    const data = Buffer.from(base64,'base64')
    check(data.length === bytes && data.toString('base64') === base64)
    if (item.type === 'image') {
      check(imageType(data) === mediaType, IMAGE)
      if (!batches.has(message)) batches.set(message,{inputs:[],targets:[]})
      const {inputs,targets} = batches.get(message)
      inputs.push({data,mediaType,name}); targets.push(out)
    } else {
      out.type = 'text'
      out.text = `Attached file (UTF-8, ${bytes} bytes), name: ${JSON.stringify(name)}\n${textContent(data)}`
    }
  }
  // DSH enforces its per-message count and aggregate byte limits on each
  // saveImages call, including when a request replays multiple earlier turns.
  for (const {inputs,targets} of batches.values()) {
    try {
      signal?.throwIfAborted()
      const refs = await ctx.attachments.saveImages(inputs)
      signal?.throwIfAborted()
      check(refs.length === inputs.length, IMAGE)
      targets.forEach((out,i) => {
        check(typeof refs[i]?.attachmentId === 'string', IMAGE)
        out.type = 'image'; out.attachment = refs[i]
      })
    } catch {
      signal?.throwIfAborted()
      throw new AttachmentError(IMAGE)
    }
  }
  return output
}
