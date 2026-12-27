// Run in a separate Desktop Electron process (ELECTRON_RUN_AS_NODE=1), with
// the path to a clean Multi-Account v0.5.22 checkout as the first argument.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Socket } from 'node:net'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { createProviders } from '../gateway/providers.js'

assert.ok(process.argv[2], 'Pass the Multi-Account checkout directory')
const root = resolve(process.argv[2])
const runtime = createRequire(join(process.env.DSH_INSTALL_DIR,'package.json'))
assert.equal(runtime(join(root,'package.json')).version,'0.5.22')
const load = path => import(pathToFileURL(path).href)
function runtimeImport(name) {
  if (name.startsWith('@earendil-works/pi-ai')) {
    const file = name.endsWith('openai-codex') ? 'providers/openai-codex.js' : 'index.js'
    return load(join(process.env.DSH_INSTALL_DIR,'../../@earendil-works/pi-ai/dist',file))
  }
  return load(runtime.resolve(name))
}

// The only secrets available to this Host are in-memory test fixtures. No
// authorization UI, live accounts, Tailscale, reset endpoint or real network.
const tables = new Map(), grants = new Map(), calls = [], refreshes = [], violations = []
const forbidden = () => { violations.push('unexpected I/O'); throw Error('External I/O forbidden') }
Socket.prototype.connect = forbidden
globalThis.WebSocket = undefined
const provider = 'chatgpt-session', model = 'gpt-6.3-astra'
const fake = issuer => {
  const claims = { 'https://api.openai.com/auth': { chatgpt_account_id: issuer } }
  return `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.fixture`
}
let hold
globalThis.fetch = async (url, init) => {
  const target = String(url)
  if (target === 'https://auth.openai.com/oauth/token') {
    const issuer = new URLSearchParams(init.body).get('refresh_token')
    if (issuer !== 'issuer-a') forbidden()
    refreshes.push(issuer)
    return Response.json({ access_token: fake(issuer), refresh_token: 'rotated', expires_in: 3600 })
  }
  const headers = new Headers(init.headers), issuer = headers.get('chatgpt-account-id')
  if (!['issuer-a','issuer-b','issuer-c'].includes(issuer) || headers.get('authorization') !== `Bearer ${fake(issuer)}`) forbidden()
  if (target === 'https://chatgpt.com/backend-api/wham/usage') {
    return Response.json({ plan_type:'plus', rate_limit:{ primary_window:{ used_percent:issuer==='issuer-a'?12:34,
      limit_window_seconds:18000, reset_at:Math.floor(Date.now()/1000)+3600 } } })
  }
  if (target.startsWith('https://chatgpt.com/backend-api/codex/models?')) {
    return Response.json({ models:[{ slug:model, visibility:'list', context_window:272000,
      max_context_window:issuer==='issuer-b'?500000:872000, multi_agent_reasoning_effort:'xhigh',
      supported_reasoning_levels:['low','medium','high','xhigh','max','ultra','persistent'].map(effort=>({effort})) }] })
  }
  if (target !== 'https://chatgpt.com/backend-api/codex/responses') forbidden()
  const data = headers.get('content-encoding') === 'zstd' ? zstdDecompressSync(init.body) : init.body
  const body = JSON.parse(Buffer.from(data).toString())
  const prompt = body.input.find(row=>row.role==='user').content[0].text
  calls.push([issuer,prompt,body.model,body.reasoning.effort])
  if (hold) { hold.enter.resolve(); await hold.release.promise }
  const item = { type:'message', id:'msg_fixture', role:'assistant', status:'completed',
    content:[{type:'output_text',text:'OK',annotations:[]}] }
  const events = [
    { type:'response.output_item.added', output_index:0, item:{...item,status:'in_progress',content:[]} },
    { type:'response.content_part.added', output_index:0, content_index:0, part:{...item.content[0],text:''} },
    { type:'response.output_text.delta', output_index:0, content_index:0, delta:'OK' },
    { type:'response.output_item.done', output_index:0, item },
    { type:'response.completed', response:{id:'resp_fixture',status:'completed',output:[item],usage:{input_tokens:1,output_tokens:1,total_tokens:2}} },
  ]
  return new Response(events.map(event=>`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    {headers:{'content-type':'text/event-stream'}})
}

const { installMultiAccount } = await load(join(root,'multi/host.js'))
async function start() {
  let adapter, selections = 0
  const routes = new Map(), disposers = []
  const ctx = {
    loader:{import:runtimeImport}, logger:{warn(){}}, on(){}, get(){},
    effect(fn) { disposers.push(fn()) }, inject(){}, agents:{get(){}}, sessions:{get(){}},
    storageDomain:{async open(spec) {
      return {table(name) {
        const key = `${spec.name}:${name}`
        if (!tables.has(key)) tables.set(key,new Map())
        const table = tables.get(key)
        return {get:id=>table.get(id), entries:()=>table.entries(), delete:async id=>table.delete(id),
          put:async (id,value)=>table.set(id,spec.tables[name].valueSchema.parse(value))}
      }, async close(){} }
    }},
    credentials:{
      describeRecord:async key=>({configured:grants.has(key)}), readRecord:async key=>structuredClone(grants.get(key)),
      async modifyRecord(key,mutate) {
        const next = await mutate(structuredClone(grants.get(key)))
        if (next !== undefined) grants.set(key,next)
        return structuredClone(grants.get(key))
      }, deleteRecord:async key=>grants.delete(key),
    },
    authorization:{registerFlow:()=>()=>{}, describe(){}, cancel(){}, begin:forbidden},
    connection:{fetch:{register(route){ routes.set(route.path,route) }}, createSharedFetchHandler(){
      return {async fetch(req){
        const path = new URL(req.url).pathname
        if (path==='/api/chatgpt-accounts' && req.method==='POST') selections++
        if (path==='/api/chatgpt-resets') forbidden()
        return routes.get(path).fetch(req)
      }}
    }},
    llm:{
      registerAdapter(ids,value){ assert.deepEqual(ids,[provider]); adapter=value },
      listProviders:()=>[{id:provider}], listModels:id=>adapter.listModels(id),
      resolveModelInfo:(...args)=>adapter.resolveModel(...args),
      isModelInCatalog:async (id,m)=>(await adapter.listModels(id)).some(row=>row.id===m),
      async prepareCall(config,signal){
        const prepared=await adapter.prepareCall(config.provider,config.model,signal)
        return {config,stream:prepared.stream,inputModalities:prepared.model.inputModalities}
      },
    },
  }
  const accounts = await installMultiAccount(ctx,{cacheTtlMs:30000})
  const gateway = createProviders(ctx)
  const bind = (id,issuer,expired=false) => grants.set(accounts.key(id),{kind:'grant',payload:{
    type:'oauth',accountId:issuer,access:fake(issuer),refresh:issuer,expires:expired?1:Date.now()+3600000,
  }})
  const send = async (id,text,options={})=>{
    const result = await Array.fromAsync(gateway.stream(`chatgpt:${id}`,{
      model, sessionId:'a'.repeat(64), reasoningEffort:'high', signal:AbortSignal.timeout(10000),
      messages:[{role:'user',id:text,content:[{type:'text',text}]}],...options,
    }))
    assert.equal(result.at(-1)?.reason?.kind,'stop')
    assert.doesNotMatch(JSON.stringify(result),/issuer-|\.fixture|rotated/)
  }
  async function close(){
    assert.ok([...accounts.activeAccounts.values(),...accounts.activeSessions.values()].every(count=>count===0))
    for (const dispose of disposers.reverse()) await dispose?.()
  }
  return {accounts,gateway,bind,send,close,selected:()=>selections}
}

let host = await start()
try {
  const a = await host.accounts.create('First'), b = await host.accounts.create('Second')
  host.bind(a,'issuer-a',true); host.bind(b,'issuer-b')
  const [catalog] = await Promise.all([host.gateway.catalog(),host.gateway.catalog()])
  assert.deepEqual(refreshes,['issuer-a'])
  assert.equal(grants.get(host.accounts.key(a)).payload.refresh,'rotated')
  assert.equal(grants.get(host.accounts.key(b)).payload.refresh,'issuer-b')
  assert.doesNotMatch(JSON.stringify(catalog),/issuer-|\.fixture|rotated/)
  assert.deepEqual(catalog.map(row=>row.limits[0].remaining),[88,66])
  assert.deepEqual(catalog.map(row=>row.models.some(m=>m.id===`${model}--ctx-872k`)),[true,false])
  await assert.rejects(host.send(a,'unbound',{purpose:'translation',sessionId:undefined}),{code:'REMOTE_ROUTE'})
  assert.equal(host.selected(),0)
  assert.equal(calls.length,0)
  await Promise.all([host.send(a,'one'),host.send(b,'two'),host.send(a,'three',{sessionId:'b'.repeat(64)})])
  assert.deepEqual(calls.splice(0).sort(),[['issuer-a','one',model,'high'],['issuer-a','three',model,'high'],['issuer-b','two',model,'high']])
  assert.equal(host.selected(),2)
  await host.send(a,'wide',{model:`${model}--ctx-872k`,reasoningEffort:'persistent'})
  assert.deepEqual(calls.splice(0),[['issuer-a','wide',model,'disabled']])
  assert.equal(host.selected(),3)
  for (const effort of ['low','medium','high','xhigh','max','ultra']) {
    await host.send(a,effort,{model:`${model}--ctx-500k`,reasoningEffort:effort})
    assert.deepEqual(calls.splice(0),[['issuer-a',effort,model,effort==='ultra'?'xhigh':effort]])
  }
  for (const id of ['gpt-6.2-sol','gpt-6.2-astra','gpt-6.1-terra']) {
    await host.send(b,id,{model:id})
    assert.deepEqual(calls.splice(0),[['issuer-b',id,id,'high']])
  }
  hold = {enter:Promise.withResolvers(),release:Promise.withResolvers()}
  const pending = host.send(a,'hold')
  try {
    await Promise.race([hold.enter.promise,pending.then(()=>assert.fail('Expected a pending request'))])
    await assert.rejects(host.accounts.remove(a),{code:'ACCOUNT_BUSY'})
  } finally { hold.release.resolve(); hold=undefined; await pending }
  assert.equal(calls.splice(0).length,1)
  await host.close()
  host = await start()
  await host.send(b,'resume',{purpose:'session-title',hasSession:true})
  await host.send(a,'report',{purpose:'timeline-report',hasSession:true})
  await host.send(b,'translate',{purpose:'translation',sessionId:undefined})
  assert.equal(host.selected(),0)
  assert.deepEqual(calls.splice(0),[['issuer-b','resume',model,'high'],['issuer-a','report',model,'high'],['issuer-b','translate',model,'high']])
  const [session] = [...host.accounts.sessions.entries()].find(([,row])=>row.accountId===b)
  await host.accounts.select(session,a)
  await assert.rejects(host.send(b,'misbound'),{code:'REMOTE_ROUTE'})
  assert.equal(await host.gateway.sessionSlot(session),a)
  await host.accounts.select(session,b)
  grants.delete(host.accounts.key(a))
  await assert.rejects(host.send(a,'offline'),{code:'REMOTE_ROUTE'})
  host.bind(a,'issuer-c')
  await host.send(a,'replaced')
  await host.accounts.remove(a)
  await assert.rejects(host.send(a,'deleted'),{code:'REMOTE_ROUTE'})
  await host.send(b,'unchanged')
  assert.deepEqual(calls,[['issuer-c','replaced',model,'high'],['issuer-b','unchanged',model,'high']])
  assert.equal(host.selected(),0)
  assert.deepEqual(violations,[])
} finally { await host.close() }
console.log('Gateway + Multi-Account 0.5.22 + native pi-ai: refresh, quotas, concurrent streams, persistent, leases, restart, auxiliary, reauth and removal passed offline.')
