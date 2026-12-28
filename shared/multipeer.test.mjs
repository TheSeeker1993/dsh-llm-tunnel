import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createBridge } from './bridge.mjs'

const peers=['100.64.1.1','100.64.1.2'], gatewayIP='100.64.1.3'
const channelId=()=>randomBytes(16).toString('hex')
const turn=()=>new Promise(resolve=>setImmediate(resolve))
const options={model:'example',messages:[]}, account='chatgpt:shared'
const finish={type:'finish',reason:{kind:'stop'}}
const stream=(system,id=randomUUID())=>({op:'stream',id,account,options:{...options,system}})
const send=(client,extra)=>Array.fromAsync(client.bridge.stream(account,{...options,...extra}))

// Three production JS bridges. The helper boundary only forwards data: each
// endpoint assigns its own channel id; peer identity never comes from data.
function setup(t,providers) {
  function endpoint(config) {
    const proc=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()})
    const output=[]
    let initial=true
    proc.stdin.on('data',bytes=>{
      const frame=JSON.parse(bytes)
      if (initial) {
        initial=false
        proc.start={mode:frame.mode,peer:frame.peer,peers:frame.peers}
        return
      }
      output.push(frame)
      proc.route(frame)
    })
    const bridge=createBridge({},config,()=>proc)
    t.after(()=>bridge.close())
    return {bridge,proc,output,event:frame=>proc.stdout.write(JSON.stringify(frame)+'\n')}
  }
  const server=endpoint({mode:'gateway',peer:'',peers,providers:{catalog:async()=>[],...providers}})
  const clients=peers.map(peer=>({...endpoint({mode:'remote',peer:gatewayIP}),peer}))
  const connect=c=>{
    c.channel=channelId();c.local=channelId()
    server.event({event:'connected',peer:c.peer,channel:c.channel})
    c.event({event:'connected',channel:c.local})
  }
  const disconnect=c=>{
    c.event({event:'disconnected',channel:c.local})
    server.event({event:'disconnected',channel:c.channel})
    c.channel=c.local=undefined
  }
  server.proc.route=({channel,data})=>{
    const c=clients.find(c=>c.channel===channel)
    if (c) {
      const local=c.local
      queueMicrotask(()=>c.event({channel:local,data}))
    }
  }
  for (const c of clients) {
    c.proc.route=({channel,data})=>{
      if (channel!==c.local) return
      const target=c.channel
      queueMicrotask(()=>server.event({channel:target,data}))
    }
    connect(c)
    c.raw=data=>server.event({channel:c.channel,data:{v:1,...data}})
  }
  const status=()=>server.bridge.status()
  const active=()=>Object.fromEntries(status().clients.map(({peer,active})=>[peer,active]))
  return {server,connect,disconnect,status,active,a:clients[0],b:clients[1]}
}

test('only the gateway helper receives the explicit client list; invalid configurations cannot launch',t=>{
  const {a,b,server}=setup(t,{})
  assert.deepEqual(server.proc.start,{mode:'gateway',peer:'',peers})
  for (const c of [a,b]) assert.deepEqual(c.proc.start,{mode:'remote',peer:gatewayIP,peers:undefined})
  let launches=0
  for (const config of [{mode:'remote'},{peer:peers[0]},{peers:[peers[0],peers[0]]},{peers:[peers[0],'192.168.1.1']},
    {peers:[peers[0],'100.64.1.0/24']},{peers:Array.from({length:9},(_,i)=>'100.64.1.'+(i+1))}]) {
    assert.throws(()=>createBridge({},{mode:'gateway',peers,...config},()=>{launches++}))
  }
  assert.equal(launches,0)
})

test('one gateway serves two remotes; disconnect, late events and reconnect stay local',{timeout:5000},async t=>{
  const calls=[],gate=Promise.withResolvers()
  const {a,b,active,status,server,connect,disconnect}=setup(t,{async *stream(id,{system,signal},peer){
    calls.push({peer,system,signal})
    if (system!=='new') await gate.promise // long-running provider ignores cancellation
    yield {type:'text-delta',index:0,text:system}
    yield finish
  }})
  const old=a.channel
  const first=assert.rejects(send(a,{system:'private-A'}),{code:'REMOTE_UNCERTAIN'})
  const second=send(b,{system:'private-B'})
  await turn()
  assert.deepEqual(active(),{[a.peer]:1,[b.peer]:1})
  disconnect(a)
  await first
  assert.equal(status().state,'connected')
  assert.deepEqual(active(),{[b.peer]:1})
  assert.equal(calls.find(c=>c.peer===a.peer).signal.aborted,true)
  assert.equal(calls.find(c=>c.peer===b.peer).signal.aborted,false)
  connect(a)
  server.event({event:'disconnected',channel:old})
  server.event({channel:old,data:{v:1,...stream('obsolete')}})
  const original=a.output.find(f=>f.data.op==='stream').data
  a.raw(original) // locally repeated RPC after reconnect must be rejected
  assert.equal((await send(a,{system:'new'}))[0].text,'new')
  gate.resolve()
  assert.equal((await second)[0].text,'private-B')
  await turn()
  assert.deepEqual(calls.map(c=>c.system).sort(),['new','private-A','private-B'])
  assert.deepEqual(active(),{[a.peer]:0,[b.peer]:0})
  assert.doesNotMatch(JSON.stringify(server.output.filter(f=>f.channel!==b.channel)),/private-B/)
  assert.doesNotMatch(JSON.stringify(server.output),/private-A/)
  disconnect(b);disconnect(a)
  assert.equal(status().state,'disconnected')
  assert.deepEqual(status().clients,[])
})

test('unknown, missing and duplicate helper peer identities do not gain a channel or evict either client',async t=>{
  const seen=[]
  const {server,a,b,active}=setup(t,{async *stream(id,args,peer){seen.push(peer);yield finish}})
  for (const peer of ['100.64.1.4',undefined,a.peer]) {
    const channel=channelId()
    server.event({event:'connected',peer,channel})
    server.event({channel,data:{v:1,...stream('untrusted'),peer:a.peer,channel:a.channel}})
    server.event({event:'disconnected',channel})
  }
  await turn()
  assert.deepEqual(seen,[]);assert.deepEqual(server.output,[])
  assert.deepEqual(active(),{[a.peer]:0,[b.peer]:0})
  a.raw({...stream('A'),peer:b.peer,channel:b.channel})
  b.raw(stream('B'));await turn()
  assert.deepEqual(seen.sort(),peers)
})

test('same RPC id on both clients is independent, including cancellation and duplicate suppression',async t=>{
  const signals=new Map(),gate=Promise.withResolvers(),id=randomUUID()
  const {a,b,server,active}=setup(t,{async *stream(slot,{signal},peer){
    signals.set(peer,signal);await gate.promise;yield finish
  }})
  a.raw(stream('A',id));b.raw(stream('B',id));await turn()
  assert.equal(signals.size,2)
  a.raw({id,op:'cancel'})
  assert.ok(signals.get(a.peer).aborted);assert.ok(!signals.get(b.peer).aborted)
  assert.deepEqual(active(),{[a.peer]:0,[b.peer]:1})
  gate.resolve();await turn()
  const replies=server.output.filter(f=>f.data.id===id && f.data.op==='chunk')
  assert.deepEqual(replies.map(f=>f.channel),[b.channel])
  a.raw(stream('retry A',id));b.raw(stream('retry B',id));await turn()
  assert.deepEqual(server.output.filter(f=>f.data.id===id && f.data.op==='error').map(f=>f.channel).sort(),[a.channel,b.channel].sort())
})

test('a successful step on the same account on another machine cannot mark a failed stream as recovered',async t=>{
  const {a,b,status,disconnect}=setup(t,{async *stream(id,{system}){
    yield system==='fail'?{type:'finish',reason:{kind:'error',failure:{code:'SERVER'}}}:finish
  }})
  const call=(c,system)=>c.raw({...stream(system),stepToken:'e'.repeat(32)})
  call(a,'fail');await turn();call(b,'ok');await turn()
  assert.equal(status().diagnostics.failed,1);assert.equal(status().diagnostics.recovered,0)
  disconnect(b);call(a,'ok');await turn()
  assert.equal(status().diagnostics.recovered,1)
})

test('gateway request limit is shared across devices and released one device at a time',async t=>{
  const {a,b,server,status,active,disconnect}=setup(t,{async *stream(id,{signal}){
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));yield finish
  }})
  for (let i=0;i<16;i++) {a.raw(stream('A'));b.raw(stream('B'))}
  await turn()
  assert.equal(status().active,32);assert.deepEqual(active(),{[a.peer]:16,[b.peer]:16})
  const extra=stream('extra');a.raw(extra);await turn()
  assert.equal(server.output.find(f=>f.channel===a.channel && f.data.id===extra.id)?.data.code,'busy')
  disconnect(a);await turn();assert.equal(status().active,16)
  b.raw(stream('new'));await turn();assert.equal(status().active,17)
  disconnect(b);await turn();assert.equal(status().active,0)
})

test('queued responses for a disconnected client are discarded without dropping sibling writes',async t=>{
  const {a,b,server,disconnect,connect}=setup(t,{})
  const write=server.proc.stdin.write.bind(server.proc.stdin)
  server.proc.stdin.write=bytes=>{write(bytes);return false}
  const ping=()=>({op:'ping',id:randomUUID()})
  const first=ping(),stale=ping(),valid=ping()
  a.raw(first);a.raw(stale);b.raw(valid)
  assert.equal(server.output.length,1)
  disconnect(a);connect(a)
  server.proc.stdin.write=write;server.proc.stdin.emit('drain');await turn()
  assert.deepEqual(server.output.map(f=>f.data.id),[first.id,valid.id])
  assert.equal(server.output.at(-1).channel,b.channel)
})

test('transfer keys cannot be consumed or canceled by another client, even across a reconnect',async t=>{
  const calls=[]
  const {a,b,connect,disconnect}=setup(t,{async *stream(id,{system},peer){calls.push([peer,system]);yield finish}})
  const key=randomUUID()
  function stage(c,system) {
    const bytes=Buffer.from(JSON.stringify({options:{...options,system}}))
    c.raw({op:'part',id:randomUUID(),key,index:0,total:bytes.length,body:bytes.toString('base64')})
  }
  const consume=c=>c.raw({op:'stream',id:randomUUID(),account,transfer:key})
  stage(a,'only A');consume(b);b.raw({op:'cancel',id:randomUUID(),transfer:key});await turn()
  assert.deepEqual(calls,[])
  stage(b,'only B');consume(a);await turn()
  stage(a,'old');disconnect(a);connect(a);consume(a);consume(b);await turn()
  assert.deepEqual(calls,[[a.peer,'only A'],[b.peer,'only B']])
})

test('same upstream account cannot expose replay metadata across clients', {timeout:5000},async t=>{
  const seen=[]
  const {a,b,server}=setup(t,{async *stream(id,{messages},peer){
    if (messages.length) seen.push([peer,messages[0].source.replayState])
    yield {...finish,replayState:{value:'server-only'}}
  }})
  const [{replayState}]=await send(a,{})
  assert.ok(replayState.response.remoteRef)
  const messages=[{role:'assistant',content:[],source:{kind:'model',replayState}}]
  await send(b,{messages});await send(a,{messages})
  assert.deepEqual(seen,[[b.peer,undefined],[a.peer,{value:'server-only'}]])
  assert.doesNotMatch(JSON.stringify(server.output),/server-only/)
})

test('search concurrency is per slot across both remotes; losing a channel does not interrupt another slot',{timeout:5000},async t=>{
  const calls=[],gate=Promise.withResolvers()
  const {a,b,disconnect}=setup(t,{async search({query},signal){
    calls.push({query,signal});await gate.promise
    return {completed:true,sources:[{url:'https://example.org/'+query}]}
  }})
  await Promise.all([a.bridge.catalog(),b.bridge.catalog()])
  const query=(c,key)=>c.bridge.search({account:'chatgpt:'+key,binding:key.repeat(64),query:key,maxResults:1,budgetMs:3000})
  const canceled=assert.rejects(query(a,'a'),/OFFLINE/);await turn()
  await assert.rejects(query(b,'a'),/LIMIT/)
  const success=query(b,'b');await turn();disconnect(a);await canceled
  assert.deepEqual(calls.map(c=>[c.query,c.signal.aborted]),[['a',true],['b',false]])
  gate.resolve();assert.equal((await success).sources[0].url,'https://example.org/b')
})

test('manual reset challenge and confirmation reach the synthetic service with the trusted channel only',{timeout:5000},async t=>{
  const seen=[]
  const {a,b}=setup(t,{
    async resets(id,signal,channel){seen.push(channel);return {accountId:id}},
    async reset(id,confirmation,signal,channel){seen.push(channel);return {accountId:id}},
  })
  await a.bridge.resets(account);await b.bridge.resets(account)
  for (const client of [a,b]) await client.bridge.reset(account,{action:'begin',token:'1'.repeat(64)})
  assert.deepEqual(seen,[a.channel,b.channel,a.channel,b.channel])
})
