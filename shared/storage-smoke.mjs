// node shared/storage-smoke.mjs <node_modules> [Remote directory] [previous Remote directory]
// Every phase starts a fresh Node process, Cordis instance and JSON storage hub.
// No real DSH profile is consulted. The bridge and host settings/routes are stubs.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import net from 'node:net'

const script=fileURLToPath(import.meta.url)
const base=fileURLToPath(new URL('../.tools/search-storage/',import.meta.url))
const [modules,current='remote',previous]=process.argv.slice(2)
assert.ok(modules,'Pass an isolated node_modules directory')
const load=name=>import(pathToFileURL(resolve(modules,name,name==='zod'?'index.js':'lib/index.js')))
const version=dir=>JSON.parse(readFileSync(join(dir,'package.json'),'utf8')).version
const policyFile=root=>join(root,'llm_remote_agents.json')
const readDisk=root=>JSON.parse(readFileSync(policyFile(root),'utf8'))
const key='gpt-search-v1'

if (previous==='--phase') {
  const [phase,slug,expectedRevision]=process.argv.slice(5)
  assert.match(slug,/^run-[a-zA-Z0-9_-]+$/)
  const root=join(base,slug)
  process.env.DSH_PROFILE_DIR=root
  delete process.env.DSH_INSTALL_DIR
  net.Socket.prototype.connect=globalThis.fetch=()=>assert.fail('Network disabled')
  const {Context}=await load('@deepseek-ai/cordis')
  const {Storage}=await load('@deepseek-ai/dsh-storage')
  const {WebRuntime}=await load('@deepseek-ai/dsh-web')
  const {LlmRuntime}=await load('@deepseek-ai/dsh-llm')
  const {mount,inject}=await import(pathToFileURL(resolve(current,'index.js')))
  const ctx=new Context(),fibers=[]
  async function add(plugin,config) {
    const fiber=ctx.plugin(plugin,config)
    fibers.push(fiber)
    await fiber.await()
  }
  let route,state='connected',epoch=1
  const bridge={status:()=>({state,epoch,features:['gpt-search-v1']}),close(){},
    catalog:async()=>[{id:'chatgpt:A',label:'Synthetic A',provider:'chatgpt-session',
      models:[{id:'gpt-6.3-astra',name:'Astra'}],search:{binding:'a'.repeat(64)}}],
    search:()=>assert.fail('Catalog checks and policy writes cannot start searches')}
  const selection=phase==='interrupted'?{}:{searchProvider:'llm-tunnel-chatgpt',fetchProvider:'http'}
  try {
    await add(Storage)
    await add(await load('@deepseek-ai/dsh-storage-json'),{root})
    await add(await load('@deepseek-ai/dsh-storage-domain'),{backend:'json'})
    new LlmRuntime(ctx)
    const web=new WebRuntime(ctx,{searchProvider:{get:()=>selection.searchProvider},fetchProvider:{get:()=>selection.fetchProvider}})
    web.registerFetchProvider({id:'http',available:()=>true,fetch:()=>assert.fail('Unexpected fetch')})
    ctx.provide('settings',{
      describe:()=>[{ns:'web',revision:4,value:selection}],
      async update(ns,patch,revision){
        assert.equal(phase,'interrupted');assert.equal(ns,'web');assert.equal(revision,4)
        Object.assign(selection,patch)
        throw Error('Simulate interruption after the web provider was selected')
      },
    })
    ctx.provide('connection',{fetch:{register:r=>{route=r}}})
    ctx.provide('loader',{import:load})
    ctx.provide('attachments',{})
    await add({name:'remote-storage-smoke',inject,apply:async child=>mount(child,{enabled:true,peer:'100.64.1.1'},()=>bridge)})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(route.path,'/api/dsh-llm-remote')
    const api=async(query='',body,expected=200)=>{
      const options=body && {method:'POST',headers:{'content-type':'application/json','x-llm-remote':body.nonce},
        body:JSON.stringify({action:'searchPolicy',search:{enabled:body.enabled,revision:body.revision,
          ...phase==='interrupted' && {pinWeb:true,webRevision:4}}})}
      const response=await route.fetch(new Request('http://localhost'+route.path+query,options))
      assert.equal(response.status,expected,phase)
      return response.json()
    }
    const {nonce,search}=await api('?searchCheck')
    if (phase!=='interrupted') {
      assert.equal(search.selected,selection.searchProvider)
      assert.equal(search.fetch,'http')
    }
    assert.equal(search.registered,true)
    assert.equal(search.support,'OK')
    const change=async enabled=>{
      const {search:saved}=await api('',{nonce,revision:search.revision,enabled})
      assert.equal(saved.enabled,enabled)
      assert.notEqual(saved.revision,expectedRevision)
      assert.match(saved.revision,/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
      const disk=JSON.parse(readDisk(root).tables.preferences[key])
      assert.equal(disk.enabled,enabled)
      assert.equal(disk.pending,undefined)
      assert.equal(disk.revision,saved.revision)
      const stale=await api('',{nonce,revision:search.revision,enabled:!enabled},409)
      if (phase!=='upgrade') assert.equal(stale.code,'STALE')
      assert.equal((await api()).search.revision,saved.revision)
    }
    if (phase==='interrupted') {
      assert.equal((await api('',{nonce,revision:search.revision,enabled:true},409)).code,'PENDING')
      assert.equal(selection.searchProvider,'llm-tunnel-chatgpt')
      assert.equal(selection.fetchProvider,'http')
      const disk=JSON.parse(readDisk(root).tables.preferences[key])
      assert.equal(disk.pending,true)
      assert.equal(disk.enabled,false)
    } else if (phase==='pending') {
      assert.equal(search.storage,'pending')
      assert.equal(search.enabled,false)
      assert.equal(search.revision,expectedRevision)
      await change(true)
    } else if (phase==='blocked-write') {
      // The unit was opened empty. A directory cannot be atomically replaced by
      // the backend's temporary JSON file: exercise an actual write rejection.
      mkdirSync(policyFile(root))
      assert.equal((await api('',{nonce,revision:search.revision,enabled:true},409)).code,'STORAGE_WRITE')
      assert.equal((await api()).search.enabled,false)
    } else if (phase==='closed') {
      // Quarantined and closed handles both throw on any read; status must
      // stay available, with an explicit diagnostic rather than an OFF grant.
      assert.equal(search.enabled,true)
      await ctx.storageDomain.get('llm_remote_agents').close()
      const invalid=(await api()).search
      assert.equal(invalid.enabled,false)
      assert.equal(invalid.storage,'read-error')
      assert.equal((await api('',{nonce,revision:search.revision,enabled:true},409)).code,'STORAGE_READ')
    } else if (phase==='corrupt') {
      assert.equal(search.enabled,false)
      assert.equal(search.storage,'corrupt')
      await change(false)
    } else {
      assert.equal(search.revision,expectedRevision)
      assert.equal(search.enabled,['on','revoke'].includes(phase))
      if (phase!=='upgrade') assert.equal(search.storage,phase==='enable'?'missing':'saved')
      if (['upgrade','enable','revoke'].includes(phase)) {
        await change(phase!=='revoke')
      } else {
        state='disconnected';epoch++
        assert.equal((await api()).search.revision,expectedRevision)
        state='connected';epoch++
        const again=(await api('?searchCheck')).search
        assert.equal(again.enabled,search.enabled)
        assert.equal(again.revision,expectedRevision)
        assert.equal(again.support,'OK')
      }
    }
  } finally {for(const fiber of fibers.reverse()) await fiber.dispose()}
} else {
  mkdirSync(base,{recursive:true})
  const run=(dir,phase,root,revision)=>execFileSync(process.execPath,
    [script,resolve(modules),resolve(dir),'--phase',phase,root.slice(base.length),revision],
    {stdio:'inherit',timeout:20000})
  run(current,'blocked-write',mkdtempSync(join(base,'run-')),'initial')
  const interrupted=mkdtempSync(join(base,'run-'))
  run(current,'interrupted',interrupted,'initial')
  run(current,'pending',interrupted,JSON.parse(readDisk(interrupted).tables.preferences[key]).revision)
  run(current,'closed',interrupted,JSON.parse(readDisk(interrupted).tables.preferences[key]).revision)
  run(current,'on',interrupted,JSON.parse(readDisk(interrupted).tables.preferences[key]).revision)
  for (const source of [previous,current].filter(Boolean)) {
    const root=mkdtempSync(join(base,'run-'))
    run(source,source===previous?'upgrade':'enable',root,'initial')
    const saved=JSON.parse(readDisk(root).tables.preferences[key])
    run(current,'on',root,saved.revision)
    run(current,'revoke',root,saved.revision)
    const disabled=readDisk(root)
    run(current,'off',root,JSON.parse(disabled.tables.preferences[key]).revision)
    disabled.tables.preferences[key]='malformed record'
    writeFileSync(policyFile(root),JSON.stringify(disabled))
    run(current,'corrupt',root,'invalid')
    run(current,'off',root,JSON.parse(readDisk(root).tables.preferences[key]).revision)
    console.log(`DSH ${version(join(modules,'@deepseek-ai/dsh-storage-domain'))}, Remote ${version(source)} -> ${version(current)}: JSON permission, cold restart, reconnect, revocation, write failure, pending and corrupt recovery OK`)
  }
}
