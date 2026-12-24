import assert from 'node:assert/strict'
import test from 'node:test'
import { chatRouting } from './routing.js'
import { createRemote,provider } from './adapter.js'
import { settingsRoute } from './index.js'

const account=id=>({id,provider:'chatgpt-session',label:'Same',models:['gpt-6.3-astra','gpt-6.2-sol'].map(id=>({id,name:id,
  reasoning:{efforts:['low','medium','high','xhigh','persistent'].map(id=>({id,name:id})),defaultEffort:'high'}}))})
const pair=(model,reasoningEffort='high')=>({provider,model,reasoningEffort})
function makeAgent(id,initial,parentSession,kind='spawn') {
  const events=parentSession?[{type:'subagent/descriptor',data:{mode:'continuable',provider:kind}}]:[]
  const session={id,header:{origin:parentSession?'subagent':undefined,isSeeded:false,parentSession},firstLiveSeq:0,
    ownEvents:()=>events,snapshotEvents:i=>events.slice(i),get seq(){return events.length}}
  let value=initial
  return {id,session,model:{current:()=>({...value}),select(next){value=next;events.push({type:'model/selection',data:next})}}}
}
async function setup() {
  const state={epoch:1,state:'connected'},bridge={status:()=>state,catalog:async()=>['A','B'].map(account)}
  const remote=createRemote(class {},bridge,'100.64.1.1',()=>{},undefined,undefined,{attempts:0})
  const [a,b]=(await remote.read()).rows.map(r=>r.models.map(m=>m.id))
  const A=makeAgent('chat-A',pair(a[0],'persistent')),B=makeAgent('chat-B',pair(b[0]))
  const agents=new Map([[A.id,A],[B.id,B]])
  const hooks={}, services={agents,systemPrompt:{section:s=>{hooks.prompt=s.text}},subagentModelSelection:{allowedRoutes:()=>state.allowed}}
  const ctx={fiber:{},get:k=>services[k],on:(k,f)=>hooks[k]=f,effect:f=>f(),llm:{async resolveCallConfig(route){
    await remote.adapter.resolveModel(route.provider,route.model);return route
  }}}
  const db=new Map();db.put=db.set.bind(db)
  const routing=chatRouting(ctx,db,remote)
  const api=settingsRoute(ctx,{},bridge,remote,null,{get:()=>null,routing})
  const request=async (id,body,nonce)=>api.fetch(new Request('http://localhost/api/dsh-llm-remote?sessionId='+id,body?{
    method:'POST',headers:{'content-type':'application/json','x-llm-remote':nonce},body:JSON.stringify(body)}:{}))
  async function spawn(parent,description='task',initial=pair(b[1],'persistent'),options={}) {
    const child=makeAgent('child',initial,parent.id,options.kind)
    const run=async()=>{
      await Promise.resolve()
      await hooks['agent/created']({agent:child,source:options.source??'startup'})
      return child.model.current()
    }
    return hooks['tools/execute']({name:options.tool??'subagent',agent:parent,arguments:{description,...options.args}},run)
  }
  const ticket={action:'ticket',sessionId:A.id,parentModel:a[0],model:b[1],reasoningEffort:'persistent'}
  return {a,b,A,B,remote,spawn,routing,ticket,request,hooks,state,ctx}
}
test('two chats choose four Sol levels and Astra independently, ignoring a global persistent default',async()=>{
  const {a,b,A,B,spawn,routing,hooks}=await setup()
  assert.ok(routing.enabled());assert.match(hooks.prompt({session:A.session}),/\[diagnostic\]/)
  const tasks=['low','medium','high','xhigh','diagnostic']
  const routes=await Promise.all([A,B].flatMap(parent=>tasks.map(level=>spawn(parent,`[${level}] work`))))
  assert.deepEqual(routes,[a,b].flatMap(keys=>tasks.map(level=>level==='diagnostic'?pair(keys[0]):pair(keys[1],level))))
  assert.deepEqual(await spawn(A,'[persistent] unrelated'),pair(a[1]))
  assert.deepEqual(A.model.current(),pair(a[0],'persistent'))
  assert.deepEqual(B.model.current(),pair(b[0]))
})
test('native explicit and workflow routes cannot leak to a different account or request persistent',async()=>{
  const {a,b,A,spawn,state}=await setup()
  for (const options of [{args:pair(b[1])},{tool:'workflow'}]) {
    await assert.rejects(spawn(A,'task',pair(b[1]),options),/отменён/)
    await assert.rejects(spawn(A,'task',pair(a[0],'persistent'),options),/отменён/)
    await assert.rejects(spawn(A,'task',{provider:'local',model:'sol'},options),/отменён/)
    assert.deepEqual(await spawn(A,'task',pair(a[1],'medium'),options),pair(a[1],'medium'))
  }
  state.allowed=[pair(b[1])]
  assert.deepEqual(await spawn(A),pair(a[0]))
  await assert.rejects(spawn(A,'task',pair(a[1]),{args:pair(a[1])}),/отменён/)
})
test('ticket bound to chat, consumed once under parallel dispatch and protected by nonce',async()=>{
  const {a,b,A,B,ticket,spawn,request,routing}=await setup()
  const {nonce}=await (await request(A.id)).json()
  assert.equal((await request(A.id,ticket,'stale')).status,403)
  assert.equal((await request(A.id,{...ticket,reasoningEffort:null},nonce)).status,409)
  assert.equal((await request(A.id,ticket,nonce)).status,200)
  assert.equal((await request(A.id,ticket,nonce)).status,409)
  assert.equal((await (await request(B.id)).json()).ticket,null)
  assert.deepEqual(await spawn(B),pair(b[1]))
  assert.deepEqual(await spawn(A,'task',pair(a[0]),{tool:'workflow'}),pair(a[0]))
  assert.ok(routing.ticket(A.id))
  const result=await Promise.all(Array.from({length:10},()=>spawn(A)))
  assert.deepEqual(result,[pair(b[1],'persistent'),...Array(9).fill(pair(a[1]))]);assert.equal(routing.ticket(A.id),null)
})
test('revoke, expiry, model round trip and reconnect invalidate grants; allowlists enforced twice',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000000})
  const {A,a,b,routing,state,ticket,spawn}=await setup()
  state.allowed=[pair(a[0])];await assert.rejects(routing.issue(ticket))
  state.allowed=undefined
  const {expiresAt}=await routing.issue(ticket)
  await assert.rejects(routing.issue({...ticket,model:null,expiresAt:expiresAt-1}))
  assert.equal(await routing.issue({...ticket,model:null,expiresAt}),null)
  await routing.issue(ticket);t.mock.timers.tick(120001);assert.equal(routing.ticket(A.id),null)
  await routing.issue(ticket);A.model.select(pair(b[0]));A.model.select(pair(a[0]));assert.equal(routing.ticket(A.id),null)
  await routing.issue(ticket);state.epoch++;assert.equal(routing.ticket(A.id),null)
  await routing.issue(ticket);state.allowed=[pair(a[0])];await assert.rejects(spawn(A),/отменён/)
  assert.equal(routing.ticket(A.id),null)
})
test('no change for resume, fork, local chat or opt-out; failure stops instead of falling back',async()=>{
  const {a,b,A,spawn,state,routing,hooks}=await setup()
  const native=pair(b[1])
  for (const options of [{kind:'fork',tool:'subagent_fork'},{source:'resume'}]) assert.deepEqual(await spawn(A,'task',native,options),native)
  const local=makeAgent('local',{provider:'local',model:'local'})
  assert.deepEqual(await spawn(local,'task',native),native)
  state.state='disconnected';await assert.rejects(spawn(A),{code:'REMOTE_OFFLINE'})
  state.state='connected';await routing.setEnabled(false);assert.equal(hooks.prompt({session:A.session}),'')
  assert.deepEqual(await spawn(A,'task',native),native)
  await routing.setEnabled(true);const task=spawn(A);A.model.select(pair(a[1]));await assert.rejects(task,/отменён/)
})
