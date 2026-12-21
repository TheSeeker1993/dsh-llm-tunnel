import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { packAttachments, unpackAttachments, AttachmentError } from './attachments.mjs'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const utf8 = Buffer.from('const greeting = "Привет!"\n')
const ref = (data, name = 'code.js') => ({name, bytes:data.length, attachmentId:'sha256:' + createHash('sha256').update(data).digest('hex')})
const image = {type:'image', attachment:{...ref(png,'one.png'), width:1, height:1, mediaType:'image/png'}}
const file = {type:'file', attachment:ref(utf8)}
const user = (...content) => ({role:'user',source:{kind:'user'},content})
const remote = (index = 0) => ({type:'image',index})
const wire = (index = 0) => ({...remote(index),name:'one.png',mediaType:'image/png',base64:png.toString('base64')})
function fixture() {
  const writes = [], reads = []
  const ctx = { attachments: {
    async readImage(r, signal) { reads.push([r,signal]); return {ref:r,data:png} },
    async *readFileStream(r, signal) {
      reads.push([r,signal]); const buf = r.name === 'image.bin' ? png : utf8
      yield buf.subarray(0,20); yield buf.subarray(20)
    },
    async saveImages(inputs) {
      writes.push(inputs)
      return inputs.map(({name},i) => ({...image.attachment, name, attachmentId:`gateway-${writes.length}-${i}`}))
    },
  } }
  return {ctx,reads,writes}
}

test('images and UTF-8 files round-trip in message order, local IDs and paths stay local', async () => {
  const {ctx,reads,writes} = fixture()
  const signal = new AbortController().signal
  const plain = {type:'text',text:'Question'}
  const messages = [user(plain,image,file),{role:'tool',content:[{type:'file',attachment:ref(png,'image.bin')}]}]
  const before = structuredClone(messages)
  const payload = await packAttachments(ctx,messages,signal)
  assert.deepEqual(messages,before)
  assert.equal(reads.length,3); assert.ok(reads.every(([,s]) => s === signal))
  assert.doesNotMatch(JSON.stringify(payload), /attachmentId|sha256:/)
  assert.deepEqual(payload.messages[0].content,[plain,remote(),{type:'file',index:1}])
  assert.equal(payload.attachments[2].mediaType,'image/png')
  const restored = await unpackAttachments(ctx,payload.messages,payload.attachments,signal)
  assert.equal(writes.length,2); assert.deepEqual(writes[0],[{data:png,mediaType:'image/png',name:'one.png'}])
  assert.equal(restored[0].content[1].attachment.attachmentId,'gateway-1-0')
  assert.equal(restored[1].content[0].attachment.attachmentId,'gateway-2-0')
  assert.equal(restored[0].content[2].type,'text'); assert.match(restored[0].content[2].text,/code\.js/)
  assert.ok(restored[0].content[2].text.endsWith(utf8.toString()))
  assert.equal(payload.messages[1].content[0].index,2)
})

test('archive handle comes only from home services; bytes never leave and image indices stay dense',async()=>{
  const {ctx}=fixture(), binary=Buffer.from([80,75,3,4,0,255])
  const zip={type:'file',attachment:{...ref(binary,'../../assets.zip'),path:'do-not-use'}}
  ctx.attachments.readFileStream=async function*(){yield binary}
  ctx.attachments.fileHostPath=()=>'/local/store/asset'
  ctx.get=key=>key==='fs' && {processPathFromHostPath:p=>p.replace('/local','/mapped')}
  const packed=await packAttachments(ctx,[user(zip,image)])
  assert.match(packed.messages[0].content[0].text,/\/mapped\/store\/asset/)
  assert.doesNotMatch(JSON.stringify(packed),/do-not-use|\.\.\/|UEsDBAD\//)
  assert.equal(packed.attachments.length,1)
  assert.deepEqual(packed.messages[0].content[1],remote(0))
  await unpackAttachments(ctx,packed.messages,packed.attachments)
  const big={...zip,attachment:{...zip.attachment,bytes:500*1024*1024}}
  ctx.attachments.readFileStream=()=>assert.fail('never buffer a large archive')
  assert.equal((await packAttachments(ctx,[user(big)])).attachments.length,0)
})

test('forged ids, malformed blocks, invalid names, encoding, aliases and unreferenced uploads never touch storage', async () => {
  const {ctx,reads,writes} = fixture()
  for (const [message,inputs] of [
    [user(image), []], [user(file), undefined], [user({...remote(),attachmentId:'id'}), [wire()]],
    [user({...remote(),attachment:image.attachment}), [wire()]], [user(remote(1)),[wire()]],
    [user(remote(),remote()),[wire(),wire(1)]], [user(remote()),[wire(),wire(1)]],
    [{role:'assistant',content:[remote()]},[wire()]], [user({type:'text',attachment:file.attachment}),[]],
    [user({type:'unsupported'}),[]], [user({type:'file',index:0}),[wire()]], [user(remote()),null],
    ...[{name:'../secret'}, {name:'C:\\work\\x'}, {name:'bad\r\nname'}, {base64:'QQ!='}, {base64:'IB=='},
      {attachmentId:'id'}, {index:1}, {path:'/etc/passwd'}, {mediaType:'image/gif'}, {mediaType:'image/svg+xml'}]
      .map(change => [user(remote()), [{...wire(),...change}]]),
  ]) await assert.rejects(unpackAttachments(ctx,[message],inputs),AttachmentError)
  assert.deepEqual(reads,[]); assert.deepEqual(writes,[])
})

test('reject invalid UTF-8, PDF and binary files at both boundaries, before preceding images can persist', async () => {
  const {ctx,writes} = fixture()
  for (const data of [Buffer.from([255]),Buffer.from('x\x00y'),Buffer.from('%PDF-1.6')]) {
    ctx.attachments.readFileStream = async function* () { yield data }
    await assert.rejects(packAttachments(ctx,[user({type:'file',attachment:ref(data,'text.txt')})]), /UTF-8/)
    const block = {type:'file',index:1}
    await assert.rejects(unpackAttachments(ctx,[user(remote(),block)],[wire(),{...block,name:'x.txt',base64:data.toString('base64')}]), /UTF-8/)
  }
  assert.deepEqual(writes,[])
})

test('aggregate limits checked before reads, DSH image limits are per message',async () => {
  const {ctx,reads,writes} = fixture()
  const huge = {...file,attachment:{...file.attachment,bytes:96*1024*1024}}
  await assert.rejects(packAttachments(ctx,[user(huge,file)]),/96 МиБ/)
  await assert.rejects(packAttachments(ctx,[user(...Array(129).fill(file))]),/128/)
  await assert.rejects(packAttachments(ctx,[user({type:'image',attachment:{...image.attachment,attachmentId:'../x'}})]),AttachmentError)
  assert.deepEqual(reads,[])
  ctx.attachments.imageLimits = {maxImagesPerMessage:1}
  await assert.rejects(unpackAttachments(ctx,[user(remote(),remote(1))],[wire(),wire(1)]),AttachmentError)
  assert.equal(writes.length,0)
  await unpackAttachments(ctx,[user(remote()),user(remote(1))],[wire(),wire(1)])
  assert.equal(writes.length,2)
})

test('verify EOF, scrub backend failures and preserve abort',async () => {
  const {ctx} = fixture()
  for (const stream of [async function* () {yield utf8; throw Error('private storage path')},
    async function* () {yield utf8.subarray(1)},async function* () {yield utf8; yield utf8}]) {
    ctx.attachments.readFileStream = stream
    await assert.rejects(packAttachments(ctx,[user(file)]), err => err.code === 'REMOTE_ATTACHMENT' && !err.message.includes('private'))
  }
  ctx.attachments.saveImages = async () => {throw Error('private storage path')}
  await assert.rejects(unpackAttachments(ctx,[user(remote())],[wire()]), err => err.code === 'REMOTE_ATTACHMENT' && !err.message.includes('private'))
  const controller = new AbortController()
  ctx.attachments.readFileStream = async function* () {yield utf8;controller.abort()}
  await assert.rejects(packAttachments(ctx,[user(file)],controller.signal),{name:'AbortError'})
  await assert.rejects(unpackAttachments(ctx,[user(remote())],[wire()],controller.signal),{name:'AbortError'})
})

test('ordinary text including path-like text is never interpreted as an attachment',async () => {
  const messages = [user({type:'text',text:'C:\\file.txt'})]
  assert.deepEqual(await packAttachments({},messages),{messages,attachments:[]})
  assert.deepEqual(await unpackAttachments({},messages),messages)
})
