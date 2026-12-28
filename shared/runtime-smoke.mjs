// Run in a separate Node process, never in the host. For each desired DSH version:
// Install @deepseek-ai/cordis and @deepseek-ai/dsh-{llm,storage-domain,agent} at
// matching versions under <stand>/node_modules. 0.4 also needs dsh-agent-team and dsh-auxiliary-model.
// node shared/runtime-smoke.mjs <stand>/node_modules [directory containing dsh-llm-gateway and dsh-llm-remote]
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { resolve, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { syncBuiltinESMExports } from 'node:module'
import childProcess from 'node:child_process'
import net from 'node:net'

const root=process.argv[2] || (process.resourcesPath && resolve(process.resourcesPath,'app.asar/dsh/node_modules'))
if (!root) throw Error('Expected path to isolated node_modules')
const bundle=role=>process.argv[3] ? pathToFileURL(resolve(process.argv[3],`dsh-llm-${role}/index.js`)) : new URL(`../${role}/index.js`,import.meta.url)
const version=async name=>JSON.parse(await readFile(resolve(root,`@deepseek-ai/${name}/package.json`),'utf8')).version
const load=name=>import(pathToFileURL(resolve(root,name,name==='zod'?'index.js':'lib/index.js')))
process.env.DSH_PROFILE_DIR=resolve(tmpdir(),'llm-tunnel-smoke-'+randomUUID())
if (process.argv[2]) delete process.env.DSH_INSTALL_DIR // never read a different CLI while testing npm packages
globalThis.fetch=net.Socket.prototype.connect=()=>{throw Error('Network disabled')}

// Replace only the helper boundary; use both unmodified Host entry points,
// the two real JS bridges, their supervisors and the production frame format.
const peers=new Map(),frames=[]
childProcess.spawn=exe=>{
  assert.equal(basename(exe),'dsh-llm-tunnel.exe')
  const proc=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()})
  proc.send=frame=>proc.stdout.write(JSON.stringify(frame)+'\n')
  proc.stdin.once('data',data=>{
    const {mode,dir,peers:allowlist,peer:address}=JSON.parse(data)
    assert.ok(dir.startsWith(process.env.DSH_PROFILE_DIR))
    const key=mode==='remote' && peers.has(mode)?'second':mode
    assert.ok(['gateway','remote'].includes(mode) && !peers.has(key))
    peers.set(key,proc)
    proc.allowlist=allowlist??[address]
    proc.stdin.on('data',line=>{
      frames.push(line.toString())
      const frame=JSON.parse(line)
      const peer=mode==='remote'?peers.get('gateway'):peers.get(frame.channel==='gateway-right'?'second':'remote')
      if (proc.channel) {
        assert.equal(frame.channel,proc.channel)
        frame.channel=proc.gatewayChannel
      } else if (peer?.channel) {
        assert.equal(frame.channel,peer.gatewayChannel)
        frame.channel=peer.channel
      }
      queueMicrotask(()=>peer?.send(frame))
    })
    proc.stdin.once('end',()=>{
      proc.stdout.end();proc.emit('exit',0);proc.emit('close',0);peers.delete(key)
      if (proc.gatewayChannel) peers.get('gateway')?.send({event:'disconnected',channel:proc.gatewayChannel})
      else for (const other of peers.values()) other.send({event:'disconnected'})
    })
  })
  return proc
}
syncBuiltinESMExports()
const {Context}=await load('@deepseek-ai/cordis')
const {LlmRuntime,LlmAdapter}=await load('@deepseek-ai/dsh-llm')
const {AgentRegistry}=await load('@deepseek-ai/dsh-agent')
const provider='chatgpt-session',model='gpt-6.3-astra',remote='llm-remote'
const slots=['A','B'].map(id=>({id,label:`Slot ${id}`,configured:true}))
const searchCalls=[]
const searchSlots=slots.map(({id})=>({account:'chatgpt:'+id,generation:id.repeat(32),ready:true}))
const grants=searchSlots.map(({account,generation})=>createHash('sha256').update(JSON.stringify([account,generation])).digest('hex'))
const bindings=new Map(),calls=[]
const pending=new Map(['until-disconnect','until-unload'].map(key=>[key,Promise.withResolvers()]))
const info={provider,id:model,name:'Astra',inputModalities:['text','image'],context:{contextWindow:272000},
  reasoning:{efforts:[{id:'high',name:'High'}],defaultEffort:'high'}}
class Synthetic extends LlmAdapter {
  providerInfo(){return {id:provider,name:'Synthetic'}}
  async listModels(){return [info]}
  async resolveModel(p,id){assert.equal(p,provider);assert.equal(id,model);return info}
  async *stream({sessionId,messages,reasoningEffort,purpose,signal}){
    const text=bindings.get(sessionId)
    assert.ok(text && /^tsnet_gateway_[a-f0-9]{64}$/.test(sessionId))
    assert.equal(reasoningEffort,'high')
    const question=messages.at(-1).content[0].text
    calls.push({text,purpose,question})
    if(pending.has(question)){
      pending.get(question).resolve(signal)
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
      signal.throwIfAborted()
    }
    await new Promise(resolve=>setImmediate(resolve))
    yield {type:'block-start',index:0,blockType:'text'}
    yield {type:'text-delta',index:0,text}
    yield {type:'block-end',index:0,block:{type:'text',text}}
    yield {type:'finish',reason:{kind:'stop'}}
  }
}
async function local(req){
  const url=new URL(req.url)
  if(url.pathname==='/api/chatgpt-accounts'){
    let key=url.searchParams.get('sessionId')
    if(req.method==='POST'){
      const {action,sessionId,accountId}=await req.json()
      assert.equal(action,'select');assert.ok(slots.some(s=>s.id===accountId));assert.ok(!bindings.has(sessionId))
      bindings.set(sessionId,accountId);key=sessionId
    }
    return Response.json({accounts:slots,sessionAccountId:bindings.get(key)??null})
  }
  if(url.pathname==='/api/chatgpt-quota') return Response.json({status:'logged-in',windows:[{id:'primary',usedPercent:15,resetsAt:Date.now()+60000}]})
  if(url.pathname==='/api/chatgpt-catalog-report') return Response.json({models:[{id:model,visibility:'list',registration:'known',reasoningLevels:['high'],contextWindow:272000}]})
  throw Error('Unexpected API')
}
async function host(role,clients){
  const ctx=new Context(),routes=new Map()
  new LlmRuntime(ctx)
  ctx.provide('sessionProjections',{async register(definition){
    return {stateOf:session=>session.events.reduce(definition.apply,definition.init(session.header,0))}
  }})
  await (await ctx.plugin(AgentRegistry)).await()
  ctx.provide('loader',{import:load})
  ctx.provide('attachments',{})
  ctx.provide('storageDomain',{async open(){
    const table=new Map();table.put=(k,v)=>table.set(k,v)
    return {table:()=>table,close(){}}
  }})
  ctx.provide('connection',{fetch:{register:r=>{assert.ok(!routes.has(r.path));routes.set(r.path,r)}},
    createSharedFetchHandler:()=>({fetch:local})})
  if(role==='gateway') {
    ctx.llm.registerAdapter([provider],new Synthetic())
    ctx.provide('chatgptSlotSearch',{version:1,listSlots:()=>searchSlots,async searchSlot({account,generation}){
      searchCalls.push(account)
      return {account,generation,completed:true,sources:[{url:'https://example.org/'}]}
    }})
  } else {
    const webSettings={}
    const {WebRuntime}=await load('@deepseek-ai/dsh-web')
    const web=new WebRuntime(ctx,{searchProvider:{get:()=>webSettings.searchProvider},fetchProvider:{get:()=>webSettings.fetchProvider}})
    web.registerFetchProvider({id:'http',available:()=>true,fetch:()=>assert.fail()})
    web.registerSearchProvider({id:'deepseek-search-api',available:()=>true,search:()=>{searchCalls.push('paid');throw Error('wrong route')}})
    ctx.provide('settings',{describe:()=>[{ns:'web',revision:7,value:webSettings}],update(ns,patch,revision){
      assert.equal(ns,'web');assert.equal(revision,7);Object.assign(webSettings,patch)
    }})
  }
  const plugin=await import(bundle(role))
  const fiber=await ctx.plugin(plugin,{enabled:true,peer:role==='gateway'?'100.64.0.2':'100.64.0.1',allowedProviders:[],
    ...clients && {peer:'',peers:clients},
    ...role==='gateway' && {searchEnabled:true,searchSlots:grants}})
  await fiber.await()
  const path='/api/dsh-llm-'+role
  assert.ok(routes.has(path),`${role} did not register its settings route: state ${fiber.state}, missing: ${plugin.inject.filter(k=>!ctx.get(k))}, paths: ${[...routes.keys()]}`)
  return {ctx,fiber,async status(query='',options,expected=200){
    const res=await routes.get(path).fetch(new Request(`http://localhost${path}${query}`,options))
    const body=await res.json()
    assert.equal(res.status,expected,body.code);return body
  }}
}
// TeamService owns the projection reducer, board, permissions and event schema.
// Session storage and the membership tree are deliberately isolated in memory.
async function teamSmoke(ctx,ids,run){
  const {TeamService}=await load('@deepseek-ai/dsh-agent-team')
  const make=(id,i,parent)=>({id,parent,model:{current:()=>({provider:remote,model:ids[i],reasoningEffort:'high'})},
    session:{id,header:{id,origin:parent?'subagent':undefined},events:[],append(type,data){this.events.push({type,data,seq:this.events.length})}}})
  const lead=make('local-private-lead',0),other=make('local-private-other',1)
  const a=make('local-private-first',0,lead),b=make('local-private-second',0,lead)
  ctx.provide('sessions',{flush:async()=>true})
  ctx.provide('sessionPersistence',{})
  ctx.provide('subagents',{rootOf:agent=>agent.parent??agent,namesOf:agent=>({self:agent.id})})
  const fiber=await ctx.plugin(TeamService,{defaultEnabled:true})
  await fiber.await()
  try {
    const team=ctx.agentTeams
    await ctx.parallel('agent/created',{agent:lead,source:'startup',signal:AbortSignal.timeout(2000)})
    assert.equal(team.isEnabled(a),true)
    assert.equal(team.isEnabled(other),false)
    await team.setEnabled(other,true)
    await assert.rejects(team.setEnabled(b,false),{code:'TEAM_LEAD_REQUIRED'})
    const first=await team.createTask(lead,{subject:'board-private-first',description:'local'})
    const second=await team.createTask(lead,{subject:'board-private-second',description:'local',blockedBy:[first.id]})
    const update=(agent,task,action)=>team.updateTask(agent,{taskId:task.id,expectedRevision:task.revision,action})
    assert.equal(team.listTasks(other).length,0)
    await assert.rejects(update(b,second,'claim'),{code:'TEAM_TASK_BLOCKED'})
    const owned=await update(a,first,'claim')
    await update(a,owned,'complete')
    assert.equal(team.getTask(b,second.id).ready,true)
    await update(b,second,'claim')
    await Promise.all([a,b].map(agent=>run(ids.indexOf(agent.model.current().model),undefined,agent.id)))
    await team.setEnabled(lead,false)
    assert.equal(team.isEnabled(b),false);assert.equal(team.isEnabled(other),true)
    await team.setEnabled(lead,true)
    const replay=make(lead.id,0)
    replay.session.events=structuredClone(lead.session.events)
    assert.deepEqual(team.listTasks(replay),team.listTasks(lead))
    assert.equal(team.isEnabled(replay),true)
    console.log('Native TeamService: default, toggle, two boards, claims/dependencies, parallel remote calls, projection replay OK')
  } finally {await fiber.dispose()}
}
// Real DSH selection and prepared calls, not the four production task schedulers.
async function auxiliarySmoke(ctx,ids){
  const {AuxiliaryModel}=await load('@deepseek-ai/dsh-auxiliary-model')
  const [primary,auxiliary]=ids.map(model=>({provider:remote,model}))
  const fiber=await ctx.plugin(AuxiliaryModel,{model:auxiliary,reasoningEffort:'high'})
  await fiber.await()
  try {
    assert.deepEqual(ctx.auxiliaryModel.previewAutomatic(new Map([['deepseek-account',[{id:'deepseek-flash'}]]])),
      {provider:'deepseek-account',model:'deepseek-flash'})
    for (const [id,defaultModel,defaultEffort,override,slot] of [
      ['session-title','auxiliary','lowest','primary',0],['timeline-report','auxiliary','inherit',undefined,1],
      ['translation','auxiliary','lowest',primary,0],['auto-review','primary','inherit',undefined,0],
    ]){
      const task=AuxiliaryModel.bindSlot(ctx,{id,label:id,defaultModel,defaultEffort})
      const remove=override && ctx.auxiliaryModel.registerPreference(id,()=>({model:override}))
      const signal=AbortSignal.timeout(5000)
      const {route,configure}=await task.resolve(primary,signal)
      assert.deepEqual(route,{provider:remote,model:ids[slot]})
      const call=await ctx.llm.prepareCall(route,signal,configure)
      const events=await Array.fromAsync(call.stream({...call.config,signal,purpose:id,sessionId:'local-private-auxiliary',
        messages:[{role:'user',content:[{type:'text',text:id}]}]}))
      assert.equal(events.at(-1).reason.kind,'stop');assert.equal(calls.at(-1).text,slots[slot].id)
      assert.equal(calls.at(-1).purpose,id)
      remove?.()
    }
    console.log('Native AuxiliaryModel: primary, auxiliary, explicit route, automatic preview OK')
  } finally {await fiber.dispose()}
}
const gateway=await host('gateway'),home=await host('remote')
const connect=channel=>{for(const peer of peers.values())peer.send({event:'connected',channel})}
const turn=()=>new Promise(resolve=>setImmediate(resolve))
const listeners=()=>['agent/request-error','agent/request-finish'].map(event=>home.ctx.events.dispatch('emit',[event]).length)
const modern=(await version('dsh-llm')).startsWith('0.4.')
try {
  assert.deepEqual(listeners(),modern?[0,1]:[1,0])
  assert.equal(peers.size,2)
  connect('one');await turn()
  assert.equal((await gateway.status()).status.state,'connected')
  const rows=(await home.status('?accounts')).accounts
  assert.deepEqual(rows.map(row=>[row.id,row.limits[0].remaining]),[['chatgpt:A',85],['chatgpt:B',85]])
  const ids=rows.map(row=>row.models[0].id)
  assert.notEqual(...ids)
  const route={provider:remote,model:ids[1]}
  let maintenance=false
  const agent={id:'local-private-worker',ctx:home.ctx,status:'idle',session:{header:{},requestContext:()=>route,seq:0,snapshotEvents:()=>[]},model:{current:()=>route},
    runMaintenance(task){
      if (maintenance) throw Error('busy')
      maintenance=true
      return task(new AbortController().signal).finally(()=>{maintenance=false})
    }}
  const search=()=>{
    const exec={agent,name:'web_search',signal:AbortSignal.timeout(3000)}
    return home.ctx.waterfall('tools/execute',exec,()=>home.ctx.web.search({query:'synthetic',llmProvider:remote},exec.signal))
  }
  await assert.rejects(search(),/OFF/)
  const {search:policy,nonce}=await home.status('?searchCheck')
  assert.equal(policy.support,'OK')
  const post=(action,search,expected,header=nonce)=>home.status('',{method:'POST',headers:{'content-type':'application/json','x-llm-remote':header},
    body:JSON.stringify({action,search})},expected)
  const saved=(await post('searchPolicy',{enabled:true,pinWeb:true,revision:policy.revision,webRevision:policy.webRevision})).search
  assert.equal(saved.storage,'saved');assert.equal(saved.protocol,'gpt-search-v1')
  const registry=home.ctx.agents, original=registry.get
  registry.get=id=>id===agent.id?agent:original.call(registry,id)
  try {
    assert.equal((await search()).sources.length,1)
    assert.deepEqual(searchCalls,['chatgpt:B'])
    const {ToolsService}=await load('@deepseek-ai/dsh-tools')
    const {NativeToolRegistry}=await import(pathToFileURL(resolve(root,'@deepseek-ai/dsh-tools/lib/pipeline.js')))
    const {applyWebSearchTool}=await load('@deepseek-ai/dsh-tool-web')
    home.ctx.provide('systemPrompt',{tools(){},section(){},getSectionOrder:()=>1})
    // As in the real host, tools belongs to a sibling fiber, not to root.
    await (await home.ctx.plugin(ToolsService)).await()
    home.ctx.tools.setRoot(new NativeToolRegistry())
    applyWebSearchTool(home.ctx,10,10,800,30000,()=>false)
    await home.ctx.parallel('agent/created',{agent})
    const input={sessionId:agent.id,model:ids[1],binding:grants[1],revision:saved.revision}
    const prepare=async()=> (await post('searchPrepare',input)).challenge
    await post('searchPrepare',input,403,'wrong')
    await post('searchPrepare',{...input,binding:grants[0]},409)
    agent.status='running';await post('searchPrepare',input,409);agent.status='idle'
    const stale=await prepare()
    route.model=ids[0];await post('searchTest',{token:stale.token,confirmed:true},409);route.model=ids[1]
    const declined=await prepare()
    await post('searchTest',{token:declined.token,confirmed:false},409)
    await post('searchTest',{token:declined.token,confirmed:true},409)
    const occupied=await prepare()
    maintenance=true
    assert.equal((await post('searchTest',{token:occupied.token,confirmed:true},409)).code,'BUSY')
    maintenance=false
    const {token,slot}=await prepare()
    assert.equal(searchCalls.length,1)
    const result=await post('searchTest',{token,confirmed:true})
    assert.equal(maintenance,false)
    assert.equal(slot,grants[1].slice(0,8));assert.equal(result.test.slot,slot)
    assert.equal(result.test.completed,true);assert.equal(result.test.count,1)
    assert.deepEqual(result.test.urls,['https://example.org/'])
    assert.equal(JSON.stringify((await home.status()).search).includes('example.org'),false)
    await post('searchTest',{token,confirmed:true},409)
    assert.deepEqual(searchCalls,['chatgpt:B','chatgpt:B'])
    console.log('Owner confirmation → DSH tools.execute → web_search → Remote → Gateway → synthetic slot: proof, stale selection and single use OK')
  } finally {registry.get=original}
  const request=(question,purpose)=>Array.fromAsync(home.ctx.llm.stream({provider:remote,model:ids[1],reasoningEffort:'high',purpose,
    signal:AbortSignal.timeout(5000),messages:[{role:'user',content:[{type:'text',text:question}]}]}))
  const interrupt=async(question,stop)=>{
    const started=calls.length
    const stream=request(question)
    const signal=await Promise.race([pending.get(question).promise,stream.then(()=>{throw Error('Generation ended before '+question)})])
    assert.equal((await gateway.status()).status.active,1)
    await stop();await turn()
    assert.ok(signal.aborted)
    const reason=(await stream).at(-1).reason
    assert.equal(reason.kind,'error')
    assert.equal(reason.failure.code,'REMOTE_UNCERTAIN')
    assert.equal(calls.length,started+1)
  }
  const unbound=await request('background','timeline-report')
  assert.equal(unbound.at(-1).reason.kind,'error')
  assert.equal(calls.length,0);assert.equal(bindings.size,0)
  const run=async(i,purpose,sessionId=`local-private-${i}`)=>{
    const signal=AbortSignal.timeout(5000),question=`query-${i}`
    const call=await home.ctx.llm.prepareCall({provider:remote,model:ids[i],reasoningEffort:'high'},signal)
    assert.equal(call.context.contextWindow,272000)
    const input={...call.config,signal,sessionId,purpose,messages:[{role:'user',content:[{type:'text',text:question}]}]}
    const chunks=await Array.fromAsync(call.stream(input))
    assert.deepEqual(chunks.at(-1).reason,{kind:'stop'})
    assert.equal(chunks.find(c=>c.type==='text-delta').text,slots[i].id)
    assert.throws(()=>call.stream(input),/only be dispatched once/)
  }
  await Promise.all([run(0),run(1)])
  assert.equal(calls.length,2)
  for(const peer of peers.values())peer.send({event:'disconnected'})
  await turn();connect('two');await turn()
  assert.deepEqual((await home.status('?accounts')).accounts.map(row=>row.models[0].id),ids)
  await run(1,'session-title')
  assert.equal(calls.length,3);assert.equal(calls[2].purpose,'session-title')
  if(modern){
    await teamSmoke(home.ctx,ids,run)
    assert.equal(calls.length,5)
    assert.equal(gateway.ctx.get('agentTeams'),undefined)
    await auxiliarySmoke(home.ctx,ids)
    assert.equal(calls.length,9)
  }
  await interrupt('until-disconnect',()=>{for(const peer of peers.values())peer.send({event:'disconnected'})})
  connect('three');await turn()
  assert.deepEqual((await home.status('?accounts')).accounts.map(row=>row.models[0].id),ids)
  assert.equal(calls.filter(c=>c.question==='until-disconnect').length,1)
  assert.doesNotMatch(frames.join(''),/board-private-|local-private-|tsnet_gateway_/)
  assert.equal((await gateway.status()).status.active,0)
  await interrupt('until-unload',()=>home.fiber.dispose())
} finally {
  await home.fiber.dispose();await gateway.fiber.dispose();await turn()
  assert.equal(peers.size,0)
  assert.deepEqual(listeners(),[0,0])
  assert.ok(!home.ctx.llm.listProviders().some(p=>p.id===remote))
}
console.log(`DSH LLM ${await version('dsh-llm')}, Cordis ${await version('cordis')}: both plugins, 2 synthetic slots, concurrent streams, reconnect, title, unload OK`)

// One Gateway, two independent Remote contexts. Like tsnet, use a different
// channel ID at each end: the helper envelope never crosses the network.
const addresses=['100.64.0.2','100.64.0.3']
bindings.clear();calls.length=0;frames.length=0
const work=await host('gateway',addresses),left=await host('remote'),right=await host('remote')
try {
  const server=peers.get('gateway')
  assert.deepEqual(server.allowlist,addresses)
  server.send({event:'ready',ip:'100.64.0.1'})
  for (const [i,key] of ['remote','second'].entries()) {
    const p=peers.get(key)
    p.channel='home-'+i;p.gatewayChannel=i?'gateway-right':'gateway-left'
    server.send({event:'connected',peer:addresses[i],channel:p.gatewayChannel})
    p.send({event:'connected',peer:'100.64.0.1',channel:p.channel})
  }
  await turn()
  const connected=async()=> (await work.status()).status.clients.map(c=>c.peer)
  assert.deepEqual(await connected(),addresses)
  const [a,b]=await Promise.all([left.status('?accounts'),right.status('?accounts')])
  const id=a.accounts[0].models[0].id
  assert.equal(id,b.accounts[0].models[0].id)
  const query=(host,text)=>Array.fromAsync(host.ctx.llm.stream({provider:remote,model:id,reasoningEffort:'high',
    sessionId:'local-private-same',signal:AbortSignal.timeout(5000),messages:[{role:'user',content:[{type:'text',text}]}]}))
  const responses=await Promise.all([query(left,'left'),query(right,'right')])
  for(const answer of responses) assert.equal(answer.at(-1).reason.kind,'stop')
  assert.deepEqual([...bindings.values()],['A','A'])
  assert.deepEqual(calls.map(c=>c.question).sort(),['left','right'])
  await left.fiber.dispose();await turn()
  assert.deepEqual(await connected(),[addresses[1]])
  assert.equal((await query(right,'remaining')).at(-1).reason.kind,'stop')
  assert.equal(bindings.size,2)
  assert.doesNotMatch(frames.join(''),/local-private-|tsnet_gateway_|100\.64\.0\.[23]/)
  console.log('Gateway + two Remote hosts: shared slot, independent bindings and isolated disconnect OK')
} finally {
  await left.fiber.dispose();await right.fiber.dispose();await work.fiber.dispose();await turn()
  assert.equal(peers.size,0)
}
