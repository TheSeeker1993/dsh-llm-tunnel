import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createBridge } from './bridge.mjs'

const turn=()=>new Promise(resolve=>setImmediate(resolve))
const request={model:'example',messages:[]}
const finish={type:'finish',reason:{kind:'stop'}}

function pair(t,providers) {
  const frames=[]
  function peer(mode) {
    const proc=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()})
    proc.stdin.once('data',()=>{}) // consume launch frame, never persist the state directory
    const bridge=createBridge({}, {mode,peer:'100.64.0.1',providers,loadPolicy:()=>({adaptive:false})},()=>proc)
    t.after(()=>bridge.close())
    const receive=frame=>proc.stdout.write(JSON.stringify(frame)+'\n')
    receive({event:'connected',channel:'one'})
    return {proc,bridge,receive}
  }
  const client=peer('remote'),server=peer('gateway')
  for(const [a,b] of [[client,server],[server,client]]) a.proc.stdin.on('data',line=>{
    const frame=JSON.parse(line)
    frames.push(frame)
    queueMicrotask(()=>b.receive(frame))
  })
  function reconnect(){
    for (const p of [client,server]) {
      p.receive({event:'disconnected'})
      p.receive({event:'connected',channel:'two'})
    }
  }
  const send=options=>Array.fromAsync(client.bridge.stream('slot',{...request,...options}))
  return {remote:client.bridge,gateway:server.bridge,frames,reconnect,send,receive:server.receive}
}

test('disconnect after submission is not a retryable transport error; stale request IDs stay spent after reconnect',async t=>{
  const gate=Promise.withResolvers()
  let calls=0
  const {send,frames,reconnect,receive,remote,gateway}=pair(t,{async *stream(id,{signal}){
    if (++calls===1) {
      signal.addEventListener('abort',gate.resolve,{once:true})
      await gate.promise
    }
    yield finish
  }})
  const task=send();await turn();assert.equal(calls,1)
  reconnect()
  await assert.rejects(task,{code:'REMOTE_UNCERTAIN'})
  const previous=frames.find(f=>f.data.op==='stream')
  receive({...previous,channel:'two'});await turn()
  assert.equal(calls,1);assert.equal(remote.status().active,0);assert.equal(gateway.status().active,0)
  assert.deepEqual(await send(),[finish]);assert.equal(calls,2)
})

test('lost reply watchdog cancels upstream once and releases the queue, without automatic replay',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let aborted=0
  const {send,frames,gateway,remote}=pair(t,{async *stream(id,{signal}){
    await new Promise(resolve=>signal.addEventListener('abort',()=>{aborted++;resolve()},{once:true}))
    yield finish
  }})
  const task=send();await turn();t.mock.timers.tick(300001)
  await assert.rejects(task,{code:'REMOTE_UNCERTAIN'});await turn()
  assert.equal(aborted,1);assert.equal(gateway.status().active,0);assert.equal(remote.status().active,0)
  assert.deepEqual(frames.map(f=>f.data.op),['stream','cancel'])
})

test('partial tool output followed by transport failure must not be replayed as a transient model request',async t=>{
  const {send}=pair(t,{async *stream(){
    yield {type:'tool-call-delta',index:0,argumentsDelta:'{}'}
    yield {type:'finish',reason:{kind:'error',failure:{code:'TRANSPORT'}}}
  }})
  const result=await send()
  assert.equal(result.at(-1).reason.failure.code,'REMOTE_UNCERTAIN')
})

test('nonzero usage without text still prevents replay on missing finish or empty response',async t=>{
  const {send,gateway}=pair(t,{async *stream(id,{system}){
    yield {type:'usage',usage:{inputTokens:0,outputTokens:0,...(system && {[system]:1})}}
    if (system!=='inputTokens') yield {type:'finish',reason:{kind:'error',failure:{code:'EMPTY_RESPONSE'}}}
  }})
  for (const system of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens','']) {
    const result=await send({system})
    assert.equal(result.at(-1).reason.failure.code,system?'REMOTE_UNCERTAIN':'EMPTY_RESPONSE')
    assert.equal(gateway.status().diagnostics.errors[0].partial,!!system)
  }
})

test('auxiliary calls carry no session ID, and a lowered output cap survives the gateway',async t=>{
  const seen=[]
  const {send,frames}=pair(t,{async *stream(id,options){
    seen.push(options.hasSession)
    yield {type:'finish',reason:{kind:'max-tokens',maxTokens:841,secret:'not-on-wire'}}
  }})
  for(const options of [{purpose:'session-title',sessionId:'home-only'},{purpose:'timeline-report',hasSession:true},{sessionId:'home-only'}]) {
    const [result]=await send(options)
    assert.deepEqual(result.reason,{kind:'max-tokens',maxTokens:841})
  }
  assert.deepEqual(seen,[true,false,true]);assert.doesNotMatch(JSON.stringify(frames),/home-only|not-on-wire/)
})

test('a duplicated reset frame is never passed to the synthetic provider twice',async t=>{
  let count=0
  const {remote,frames,receive}=pair(t,{async reset(){count++;return {outcome:'unknown'}}})
  await remote.reset('chatgpt:abc',{action:'consume',token:'1'.repeat(64)})
  receive(frames.find(f=>f.data.op==='reset'));await turn()
  assert.equal(count,1)
})
