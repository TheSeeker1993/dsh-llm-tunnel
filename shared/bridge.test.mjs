import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {createProviders} from '../gateway/providers.js'
import {createRemote,provider} from '../remote/adapter.js'
import {createBridge} from './bridge.mjs'

const options = {model:'one',messages:[{role:'user',content:[{type:'text',text:'Hi'}]}]}
const end = {type:'finish',reason:{kind:'stop'}}
const accounts = [{id:'slot',label:'A',provider:'chat',models:[{id:'one',name:'One'}]}]
function setup(t,stream, catalog=async()=>accounts, extra={}, home={}, work={}, filter=()=>{}) {
  const wire=[]
  function pipe() {
    const p = Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}})
    p.event = event=>p.stdout.write(JSON.stringify(event)+'\n')
    p.stdin.once('data',data=>{p.config=JSON.parse(data)})
    return p
  }
  const client=pipe(),server=pipe()
  const remote=createBridge(home, {mode:'remote',peer:'100.64.0.1'},()=>client)
  const gateway=createBridge(work, {mode:'gateway',peer:'100.64.0.2',providers:{stream,catalog,...extra}},()=>server)
  t.after(()=>{remote.close();gateway.close()})
  for (const [a,b] of [[client,server],[server,client]]) {
    a.stdin.on('data',buf=>{
      wire.push(buf.toString())
      const {data,channel}=JSON.parse(buf)
      filter(data)
      queueMicrotask(()=>b.event({channel,data}))
    })
    a.event({event:'connected',channel:'one'})
  }
  return {remote,gateway,client,server,wire}
}

const run=(remote,id,signal)=>Array.fromAsync(remote.stream(String(id),{...options,signal}))
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve))
function counts(bridge) {
  const {active,queued,limit}=bridge.status()
  return [active,queued,limit]
}
function hold() {
  const started=[], gates=new Map()
  async function* stream(id,{signal}) {
    const gate=Promise.withResolvers()
    gates.set(id,gate); started.push(id)
    signal.addEventListener('abort',()=>gate.resolve(),{once:true})
    await gate.promise
    yield end
  }
  return {started,stream,release:id=>gates.get(String(id)).resolve(),all:()=>gates.forEach(g=>g.resolve())}
}

for (const n of [10,32,41]) test(`FIFO with ${n} concurrent logical generations`,{timeout:5000}, async t=>{
  const h=hold(), {remote,gateway,wire}=setup(t,h.stream)
  await remote.catalog()
  const jobs=Array.from({length:n},(_,i)=>run(remote,i))
  await nextTurn()
  const admitted=Math.min(32,n)
  assert.deepEqual(counts(remote),[admitted,n-admitted,32])
  assert.deepEqual(counts(gateway),[admitted,0,32])
  assert.equal(h.started.length,admitted)
  for(let i=admitted;i<n;i++) {
    h.release(i-admitted);await nextTurn()
    assert.equal(h.started.at(-1),String(i))
    assert.deepEqual(counts(remote),[32,n-1-i,32])
  }
  h.all(); await Promise.all(jobs)
  assert.deepEqual(h.started,Array.from({length:n},(_,i)=>String(i)))
  assert.equal(wire.filter(s=>JSON.parse(s).data.op==='stream').length,n)
  assert.deepEqual(counts(remote),[0,0,32]); assert.deepEqual(counts(gateway),[0,0,32])
})

test('abort releases both slots while reader is paused on a partial response',{timeout:3000},async t=>{
  const {remote,gateway}=setup(t,async function*(id,{signal}){
    const stopped=Promise.withResolvers()
    signal.addEventListener('abort',stopped.resolve,{once:true})
    yield {type:'text-delta',text:'pause',index:0}
    await stopped.promise
  })
  await remote.catalog()
  const ctrl=new AbortController(),stream=remote.stream('a',{...options,signal:ctrl.signal})
  await stream.next();ctrl.abort();await nextTurn()
  assert.deepEqual(counts(remote),[0,0,32]);assert.deepEqual(counts(gateway),[0,0,32])
  await assert.rejects(stream.next(),{name:'AbortError'})
})

test('old gateway stays at eight, queued abort and disconnect never resend after reconnect',{timeout:5000},async t=>{
  const h=hold(), {remote,client,server}=setup(t,h.stream,undefined,{}, {}, {},msg=>delete msg.limit)
  await remote.catalog()
  const ctrl=new AbortController()
  const jobs=Array.from({length:11},(_,i)=>run(remote,i,i===9?ctrl.signal:undefined))
  const results=Promise.allSettled(jobs)
  await nextTurn(); assert.deepEqual(counts(remote),[8,3,8])
  ctrl.abort(); await assert.rejects(jobs[9],{name:'AbortError'})
  assert.deepEqual(counts(remote),[8,2,8])
  h.release(0); await nextTurn(); assert.equal(h.started.at(-1),'8')
  for (const p of [client,server]) {p.event({event:'disconnected'});p.event({event:'connected',channel:'two'})}
  assert.equal((await results).filter(r=>r.status==='rejected').length,10)
  await nextTurn();assert.deepEqual(counts(remote),[0,0,8]);assert.equal(h.started.length,9)
})

test('catalog preflight can wait behind a full set of long-running agents',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const h=hold(), {remote}=setup(t,h.stream)
  await remote.catalog()
  const active=Array.from({length:32},(_,i)=>run(remote,i))
  await nextTurn()
  const next=remote.catalog()
  t.mock.timers.tick(31000);await nextTurn()
  assert.deepEqual(counts(remote),[32,1,32])
  h.release(0);assert.deepEqual(await next,accounts)
  h.all();await Promise.all(active)
})

test('queue is bounded; expiry never invokes the provider or reset handler',{timeout:5000},async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let resets=0
  const h=hold(), {remote}=setup(t,h.stream,undefined,{async reset(){resets++}})
  await remote.catalog()
  const active=Array.from({length:32},(_,i)=>run(remote,i))
  await nextTurn()
  const control=remote.reset('chatgpt:x',{action:'consume',token:'a'.repeat(64)})
  const queued=Promise.allSettled(Array.from({length:127},(_,i)=>run(remote,32+i)))
  assert.deepEqual(counts(remote),[32,128,32])
  await assert.rejects(run(remote,'excess'),/заполнена/)
  t.mock.timers.tick(30001);await assert.rejects(control,/очереди/)
  assert.deepEqual(counts(remote),[32,127,32])
  t.mock.timers.tick(90000)
  assert.ok((await queued).every(r=>r.status==='rejected' && /очереди/.test(r.reason.message)))
  assert.deepEqual(counts(remote),[32,0,32]);h.all(); await Promise.all(active)
  assert.equal(resets,0); assert.equal(h.started.length,32)
})

test('backpressure waits for drain on both pipes; canceled writes are not sent twice',{timeout:5000},async t=>{
  const sent=[]
  const {remote,client,server}=setup(t,async function*(id){sent.push(id);yield end})
  await remote.catalog()
  for (const p of [client,server]) {
    const write=p.stdin.write.bind(p.stdin)
    p.stdin.write=buf=>{write(buf);return false}
  }
  const stop=new AbortController()
  const a=run(remote,1),b=run(remote,2,stop.signal),c=run(remote,3)
  await nextTurn(); assert.deepEqual(sent,['1'])
  stop.abort(); await assert.rejects(b,{name:'AbortError'})
  client.stdin.emit('drain');await nextTurn();assert.deepEqual(sent,['1','3'])
  assert.equal(remote.status().active,1)
  server.stdin.emit('drain');await Promise.all([a,c]);assert.deepEqual(sent,['1','3'])
})

test('attachment admission reserves bytes before reading, abort frees a waiting slot',{timeout:5000},async t=>{
  const ctrl=new AbortController(), reads=[],gate=Promise.withResolvers()
  const home={attachments:{async readImage(ref){reads.push(ref.name);await gate.promise;throw Error('test')}}}
  const {remote}=setup(t,null,undefined,{},home)
  await remote.catalog()
  const start=(name,signal)=>Array.fromAsync(remote.stream('a',{...options,signal,messages:[{role:'user',content:[0,1].map(i=>({type:'image',attachment:{attachmentId:'sha256:'+String(i).repeat(64),mediaType:'image/png',bytes:40*1024*1024,name}}))}]}))
  const first=start('first'),second=start('second',ctrl.signal)
  await nextTurn();assert.deepEqual(reads,['first']);assert.deepEqual(counts(remote),[1,1,32])
  ctrl.abort();await assert.rejects(second,{name:'AbortError'})
  gate.resolve();await assert.rejects(first,{code:'REMOTE_ATTACHMENT'})
  assert.deepEqual(reads,['first']);assert.deepEqual(counts(remote),[0,0,32])
})
test('catalog, multiplexed streams and account-bound replay; no auth metadata on wire',async t=>{
  const recorded=[]
  const {remote,wire}=setup(t,async function*(id,args){
    recorded.push(args)
    yield {type:'text-delta',text:id,index:0}
    yield {...end,replayState:{response:'server-only'}}
  })
  assert.deepEqual(await remote.catalog(),accounts)
  const [a,b]=await Promise.all(['a','b'].map(id=>Array.fromAsync(remote.stream(id,{...options,auth:'client-only',provider:'other'}))))
  assert.equal(a[0].text,'a'); assert.equal(b[0].text,'b')
  for(const id of ['a','b']) await Array.fromAsync(remote.stream(id,{...options,messages:[{role:'assistant',content:[],source:{kind:'model',replayState:a[1].replayState}}]}))
  assert.equal(recorded[2].messages[0].source.replayState.response,'server-only')
  assert.equal(recorded[3].messages[0].source.replayState,undefined)
  assert.equal(recorded[0].provider,undefined)
  assert.doesNotMatch(wire.join(''),/server-only|client-only/)
})
test('no attachment references, no fallbacks and no provider error bodies',async t=>{
  const {remote,client,wire}=setup(t,async function*(){yield {type:'finish',reason:{kind:'error',failure:{status:429,message:'secret'}}}})
  await assert.rejects(Array.fromAsync(remote.stream('a',{...options,messages:[{content:[{type:'image'}]}]})),{code:'REMOTE_ATTACHMENT'})
  assert.equal(wire.length,0)
  const [finish]=await Array.fromAsync(remote.stream('a',options))
  assert.equal(finish.reason.failure.status,429)
  assert.doesNotMatch(wire.join(''),/secret/)
  client.event({event:'disconnected'})
  await assert.rejects(remote.catalog(),/Нет связи/)
  await assert.rejects(Array.fromAsync(remote.stream('a',options)),/Нет связи/)
})
for (const mode of ['abort','disconnect','return']) test(`abort upstream: ${mode}`, {timeout:3000}, async t=>{
  const aborted=Promise.withResolvers()
  const {remote,client,server}=setup(t,async function*(id,{signal}){
    signal.addEventListener('abort',()=>aborted.resolve())
    yield {type:'text-delta',text:'partial',index:0}
    await aborted.promise
  })
  const ctrl=new AbortController()
  const stream=remote.stream('a',{...options,signal:ctrl.signal})
  assert.equal((await stream.next()).value.text,'partial')
  if(mode==='return') await stream.return()
  else {
    const read=stream.next()
    if(mode==='abort') ctrl.abort()
    else for(const p of [client,server]) p.event({event:'disconnected'})
    await assert.rejects(read)
  }
  await aborted.promise
})
test('stale channel and malformed request ignored; failure sanitized',async t=>{
  const {remote,server,wire}=setup(t,async function*(){throw Error('SECRET')})
  server.event({channel:'old',data:{v:1,id:'a'.repeat(36),op:'catalog'}})
  server.event({channel:'one',data:{v:1,id:'bad',op:'catalog'}})
  assert.equal(wire.length,0)
  await assert.rejects(Array.fromAsync(remote.stream('a',options)),/отклонил/)
  assert.doesNotMatch(wire.join(''),/SECRET/)
})
test('helper login must use Tailscale origin',t=>{
  const {remote,client}=setup(t)
  client.event({event:'login',url:'https://login.tailscale.com/a/test'})
  assert.equal(remote.status().state,'login')
  client.event({event:'login',url:'https://login.tailscale.com.other.example/a/test'})
  assert.equal(remote.status().state,'error')
  assert.equal(remote.status().url,'')
})

test('large mixed tool screenshot and code pass over bounded frames; persistent sessions are opaque',async t=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lFcAAAAASUVORK5CYII=','base64')
  const code=Buffer.from('export const sprite = 42;')
  const home={attachments:{async readImage(){return {data:png}},async *readFileStream(){yield code}}}
  const work={attachments:{async saveImages([image]){assert.deepEqual(image.data,png);return [{attachmentId:'installed'}]}}}
  const ref={attachmentId:'sha256:'+'1'.repeat(64),bytes:png.length,mediaType:'image/png'}
  let actual
  const {remote,wire}=setup(t,async function*(id,args){actual=args; yield end},undefined,{async validateMedia(){},withImages:(_,dispatch)=>dispatch(work)},home,work)
  await remote.catalog()
  const messages=[{role:'user',content:[{type:'text',text:'a'.repeat(17*1024*1024)},{type:'file',attachment:{...ref,bytes:code.length,name:'game.js'}}]},
    {role:'tool',content:[{type:'image',attachment:ref}]}]
  await Array.fromAsync(remote.stream('slot',{...options,messages,reasoningEffort:'persistent',sessionId:'home-only'}))
  assert.match(actual.sessionId,/^[a-f0-9]{64}$/)
  assert.equal(actual.messages[1].content[0].attachment.attachmentId,'installed')
  assert.match(actual.messages[0].content[1].text,/export const sprite/)
  assert.ok(wire.every(line=>Buffer.byteLength(line)<16*1024*1024 && !line.includes('home-only')))
  assert.ok(wire.filter(s=>s.includes('"op":"part"')).length>4)
})

test('reset needs explicit confirmation and never retries after upstream error',async t=>{
  let calls=0
  const {remote}=setup(t,null,undefined,{async resets(accountId){return {accountId,availableCount:1}},async reset(){calls++; throw Error('failed')}})
  const account='chatgpt:abc'
  assert.equal((await remote.resets(account)).availableCount,1)
  await assert.rejects(remote.reset(account,{action:'consume',token:'bad'}));assert.equal(calls,0)
  await assert.rejects(remote.reset(account,{action:'consume',token:'f'.repeat(64)}));assert.equal(calls,1)
})

test('home adapter → bridge → gateway → local DSH; slot, tools and secondary provider',async t=>{
  const bindings=new Map(), calls=[]
  const llm={
    listProviders:()=>['chatgpt-session','kimi','disabled'].map(id=>({id,name:id})),
    async listModels(provider){return [{provider,id:'one',name:'One'}]},
    async resolveModelInfo(provider,id){return {provider,id,context:{contextWindow:32000}}},
    async isModelInCatalog(provider,id){return id==='one'},
    async prepareCall(config){return {config,async *stream(args){
      calls.push({account:bindings.get(args.sessionId),...args})
      yield {type:'block-start',index:0,blockType:'tool-call'}
      yield {type:'tool-call-delta',index:0,id:'1',name:'read',argumentsDelta:'{}'}
      yield {type:'block-end',index:0,block:{type:'tool-call',id:'1',name:'read',arguments:'{}'}}
      yield {type:'finish',reason:{kind:'tool-calls'}}
    }}},
  }
  const connection={createSharedFetchHandler:()=>({async fetch(req){
    const url=new URL(req.url)
    if(url.pathname==='/api/chatgpt-quota') return Response.json({status:'logged-in',windows:[{id:'primary',windowDurationMins:300,usedPercent:35,resetsAt:Date.now()+10000}]})
    assert.equal(url.pathname,'/api/chatgpt-accounts')
    let sid=url.searchParams.get('sessionId')
    if(req.method==='POST'){
      const body=await req.json(); sid=body.sessionId
      assert.equal(body.action,'select');bindings.set(sid,body.accountId)
    }
    return Response.json({accounts:['a','b'].map(id=>({id,label:id,configured:true})),sessionAccountId:bindings.get(sid)??null})
  }})}
  const upstream=createProviders({llm,connection},['kimi'])
  const {remote}=setup(t,upstream.stream.bind(upstream),upstream.catalog.bind(upstream))
  const {adapter,read}=createRemote(class {},remote,'100.64.0.1',()=>{})
  const {rows}=await read()
  assert.equal(rows.length,3); assert.equal(rows.find(r=>r.label==='a').limits[0].remaining,65)
  const models=await adapter.listModels(provider)
  const batches=await Promise.all(models.map(m=>Array.fromAsync(adapter.stream({...options,provider,model:m.id,sessionId:'home',tools:[{name:'read',description:'Read',parameters:{}}]}))))
  assert.deepEqual(calls.map(c=>c.account??c.provider).sort(),['a','b','kimi'])
  assert.ok(calls.every(c=>c.sessionId!=='home' && c.model==='one' && c.tools[0].name==='read'))
  assert.ok(batches.every(b=>b[1].type==='tool-call-delta' && b.at(-1).reason.kind==='tool-calls'))
})
