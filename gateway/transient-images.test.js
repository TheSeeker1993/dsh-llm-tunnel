import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { withImages, sweep } from './transient-images.js'

const ref={attachmentId:'sha256:'+'1'.repeat(64)}
class Store {
  imageLimits={}; normalizationPolicy={}
  saveImages(){assert.fail('never publish')}
  readImage(){return 'original'}
  imageHostPath(){return 'local'}
  readImageRequest(){return 'local variant'}
}
async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'gateway-image-tests-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const api={
    async prepareImageFile({data}){return {ref,data}},
    async readRequestImageFile(dir,image){
      const cache=join(dir,'request-images')
      await mkdir(cache,{recursive:true})
      await writeFile(join(cache,'variant'),image.data)
      return image.data
    },
  }
  const store=new Store(),ctx={attachments:store,loader:{import:async()=>api}}
  const run=(task,signal=new AbortController().signal)=>withImages(ctx,signal,task,root)
  return {root,store,run,api}
}
test('parallel chats and local history with the same digest remain independent',async t=>{
  const {root,store,run}=await fixture(t)
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  const one=run(async({attachments})=>{
    await attachments.saveImages([{data:'one'}]); started.resolve(); await finish.promise
    assert.equal(await store.readImageRequest(ref),'one')
  })
  await started.promise
  assert.equal(store.readImageRequest(ref),'local variant')
  await run(async({attachments})=>{
    await attachments.saveImages([{data:'two'}]); assert.equal(await store.readImageRequest(ref),'two')
    assert.equal(store.imageHostPath(ref),undefined)
    assert.equal(store.imageHostPath({attachmentId:'unrelated'}),'local')
    await sweep(root);assert.equal((await readdir(root)).length,2)
  })
  assert.equal((await readdir(root)).length,1)
  finish.resolve();await one
  assert.deepEqual(await readdir(root),[])
  assert.equal(store.readImage(ref),'original'); assert.equal(Object.hasOwn(store,'readImageRequest'),false)
})
test('failure and cancellation wait for outstanding encoders before removal',async t=>{
  const {root,store,run}=await fixture(t)
  const controller=new AbortController()
  await assert.rejects(run(async({attachments})=>{
    await attachments.saveImages([{data:'transient'}]); void store.readImageRequest(ref)
    controller.abort();controller.signal.throwIfAborted()
  },controller.signal),{name:'AbortError'})
  assert.deepEqual(await readdir(root),[])
  await assert.rejects(run(async()=>{throw Error('offline')}),/offline/)
  assert.deepEqual(await readdir(root),[])
  assert.equal(store.imageHostPath(ref),'local')
})
test('crash cleanup requires an owned marker and a dead process; foreign data survives',async t=>{
  const {root}=await fixture(t)
  const dead=2147483647
  const name=`request-${dead}-${randomUUID()}`,foreign=`request-${dead}-${randomUUID()}`
  for(const key of [name,foreign]) {
    await mkdir(join(root,key,'request-images'),{recursive:true})
    await writeFile(join(root,key,'.owner'),key===name?`dsh-llm-gateway-image-cache-v1:${key}`:'unrelated')
  }
  await sweep(root)
  assert.deepEqual(await readdir(root),[foreign])
  assert.equal(await readFile(join(root,foreign,'.owner'),'utf8'),'unrelated')
})
