import assert from 'node:assert/strict'
import test from 'node:test'
import { createRemote,provider } from './adapter.js'
import { defaultLoad,loadPreferences } from './agents.js'
import { isLead,routeAttachments,settingsRoute } from './index.js'
import { trackSteps } from './retries.js'

const peer='100.64.1.1'
const ref={attachmentId:'sha256:'+'1'.repeat(64),mediaType:'image/png',bytes:65536}
const frames=n=>Array.from({length:n},()=>({role:'tool',content:[{type:'image',attachment:ref}]}))
const end={type:'finish',reason:{kind:'stop'}}
test('a temporarily incomplete catalog cannot downgrade the requested effort or dispatch early',async()=>{
  const row={id:'a',label:'A',provider:'chatgpt-session',models:[{id:'one',name:'Model',context:{contextWindow:500000}}]}
  const low={id:'low',name:'Low'},ultra={id:'ultra',name:'Ultra'}
  let probes=0,dispatches=0
  const bridge={status:()=>({state:'connected'}),async catalog(){
    const pending=++probes<3
    return [{...row,agentCatalog:pending?null:[{id:'one',efforts:['low','ultra']}],
      models:[{...row.models[0],reasoning:{efforts:pending?[low]:[low,ultra]}}]}]
  },async *stream(id,options){dispatches++;assert.equal(probes,3);assert.equal(options.reasoningEffort,'ultra');yield end}}
  const {adapter}=createRemote(class {},bridge,peer,()=>{},undefined,undefined,{wait:()=>1,attempts:3})
  const [model]=await adapter.listModels()
  assert.deepEqual(await Array.fromAsync(adapter.stream({provider,model:model.id,reasoningEffort:'ultra',messages:[]})),[end])
  assert.equal(dispatches,1)
})
test('one opaque token per loop step, not per session; auxiliary requests never join the series',async()=>{
  let hook
  const steps=trackSteps({on(name,cb){assert.equal(name,'agent/request');hook=cb}})
  const signal=new AbortController().signal, route={provider,model:'exact-a',reasoningEffort:'high'}
  const begin=(step,id='agent')=>hook({agent:{id},turn:1,step,signal},async()=>route)
  const request={...route,sessionId:'agent',signal}
  await begin(3);const first=steps.forRequest(request)
  assert.match(first.token,/^[0-9a-f]{32}$/)
  assert.equal(steps.forRequest({...request,purpose:'compaction'}),undefined)
  assert.equal(steps.forRequest({...request,model:'exact-b'}),undefined)
  assert.equal(steps.forRequest({...request,sessionId:'other'}),undefined)
  await begin(3);assert.equal(steps.forRequest(request).token,first.token)
  await begin(4);assert.notEqual(steps.forRequest(request).token,first.token)
  await begin(3,'other');assert.equal(steps.forRequest(request),undefined)
})

test('the same retry can prepare offline but must verify the live channel and model again before dispatch',async()=>{
  let hook,state='connected',epoch=1,count=0,window=500000
  const steps=trackSteps({on(_,cb){hook=cb}}),tokens=[]
  const bridge={status:()=>({state,epoch,features:['ping']}),ping:async()=>true,
    catalog:async()=>[{id:'test',provider:'chatgpt-session',label:'A',models:[{id:'one',name:'Sol',context:{contextWindow:window}}]}],
    async *stream(id,options){count++;tokens.push(options.stepToken);yield count===1?{type:'finish',reason:{kind:'error',failure:{code:'TRANSPORT'}}}:end}}
  const {adapter}=createRemote(class {},bridge,peer,()=>{},undefined,undefined,{steps,attempts:0})
  const [model]=await adapter.listModels(),signal=new AbortController().signal
  const request={provider,sessionId:'test',model:model.id,signal,messages:[]}
  const prepare=async step=>{
    await hook({agent:{id:'test'},turn:1,step,signal},async()=>({provider,model:model.id}))
    return adapter.prepareCall(provider,model.id,signal)
  }
  const send=call=>Array.fromAsync(call.stream(request))
  assert.equal((await send(await prepare(1)))[0].reason.failure.code,'TRANSPORT')
  state='disconnected';epoch++
  const again=await prepare(1);assert.equal(again.model.context.contextWindow,500000)
  await assert.rejects(send(again),{code:'REMOTE_OFFLINE'});assert.equal(count,1)
  state='connected';window=272000;epoch++
  assert.equal((await send(await prepare(1)))[0].reason.failure.code,'REMOTE_ROUTE');assert.equal(count,1)
  window=500000;epoch++;assert.deepEqual(await send(await prepare(1)),[end]);assert.equal(count,2)
  assert.ok(tokens[0]);assert.equal(tokens[0],tokens[1]);state='disconnected'
  await assert.rejects(prepare(2),{code:'REMOTE_OFFLINE'})
})
async function fixture() {
  const headers={main:{},worker:{origin:'subagent'},nested:{delegationDepth:2},side:{origin:'side'}}
  const ctx={get:()=>({get:id=>({session:{header:headers[id]}})}),fiber:{}}
  const calls=[]
  const bridge={status:()=>({state:'connected',features:['parts']}),
    catalog:async()=>[{id:'test',provider:'chatgpt-session',label:'A',models:[{id:'one',name:'Model',inputModalities:['image']}]}],
    async *stream(id,options){
      calls.push(options)
      const count=options.messages.filter(m=>m.content[0]?.type==='image').length
      if(count>50 || options.system==='invalid') yield {type:'finish',reason:{kind:'error',failure:{code:'IMAGE_OFFLOAD_REQUIRED',offloadImages:10}}}
      else yield end
    }}
  const remote=createRemote(class {},bridge,peer,()=>{},undefined,o=>isLead(ctx,o))
  const [route]=await remote.adapter.listModels()
  const run=(messages,extra)=>Array.fromAsync(routeAttachments({provider,model:route.id,sessionId:'main',messages,...extra},null,remote.adapter))
  return {ctx,bridge,remote,calls,run}
}
test('ordinary and summary requests respect per-occurrence offloads even for repeated image IDs',async()=>{
  for (const purpose of [undefined,'compaction']) {
    const {calls,run}=await fixture()
    const input=frames(53)
    const [first]=await run(input,{purpose})
    assert.equal(first.reason.failure.offloadImages,10)
    const marked=input.map((m,i)=>i<10?{...m,content:[{...m.content[0],offloaded:true}]}:m)
    assert.deepEqual(await run(marked,{purpose}),[end])
    assert.equal(calls.length,2)
    assert.equal(calls[1].messages.filter(m=>m.content[0].type==='image').length,43)
    assert.doesNotMatch(JSON.stringify(calls[1].messages.slice(0,10)),/sha256|attachmentId/)
    assert.equal(marked[0].content[0].type,'image');assert.equal(input[0].content[0].offloaded,undefined)
    assert.equal(calls[1].chatPriority,purpose?'background':'lead')
  }
})
test('session origin and auxiliary purpose, not injected priority, control reservation',async()=>{
  const {calls,run}=await fixture()
  for (const sessionId of ['worker','nested','side','unknown',undefined]) await run(frames(1),{sessionId,chatPriority:'lead'})
  await run(frames(1),{purpose:'timeline-report'})
  assert.ok(calls.every(o=>o.chatPriority==='background'))
})
test('untrusted image counts cannot make DSH offload unrelated occurrences',async()=>{
  const {run}=await fixture()
  const [answer]=await run(frames(1),{system:'invalid'})
  assert.equal(answer.reason.failure.code,'IMAGE_LIMIT');assert.equal(answer.reason.failure.offloadImages,undefined)
})
test('tunnel count and byte caps request an exact repair before packing',async()=>{
  const {calls,run}=await fixture()
  const [count]=await run(frames(132));assert.equal(count.reason.failure.offloadImages,4)
  const big=frames(10).map(m=>({...m,content:[{type:'image',attachment:{...ref,bytes:12*1024*1024}}]}))
  const [bytes]=await run(big);assert.equal(bytes.reason.failure.offloadImages,2)
  assert.equal(calls.length,0)
})
test('load settings persist, reject stale writes, and update the live queue only after commit',async()=>{
  const {ctx,remote,bridge}=await fixture(),table=new Map()
  table.put=table.set.bind(table)
  let refreshed=0;bridge.refreshPolicy=()=>refreshed++
  const api=settingsRoute(ctx,{},bridge,remote,null,{get:()=>null,load:loadPreferences(table)})
  const url='http://localhost/api/dsh-llm-remote'
  const {nonce,loadPolicy}=await (await api.fetch(new Request(url))).json()
  assert.deepEqual(loadPolicy,defaultLoad)
  const save=(value,base=loadPolicy,key=nonce)=>api.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json','x-llm-remote':key},body:JSON.stringify({action:'loadPolicy',base,loadPolicy:value})}))
  for (const patch of [{max:33},{max:1},{heavy:5},{adaptive:0},{retries:11},{retries:-1},{max:1.5}]) assert.equal((await save({...loadPolicy,...patch})).status,409)
  assert.equal((await save(loadPolicy,loadPolicy,'bad')).status,403)
  const value={max:4,heavy:2,adaptive:true,retries:0}
  assert.equal((await save(value)).status,200);assert.equal((await save(defaultLoad)).status,409)
  assert.deepEqual(loadPreferences(table).get(),value);assert.equal(refreshed,1)
})
