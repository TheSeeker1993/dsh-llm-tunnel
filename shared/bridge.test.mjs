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
function setup(t,stream, catalog=async()=>accounts, extra={}, home={}, work={}) {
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
      queueMicrotask(()=>b.event({channel,data}))
    })
    a.event({event:'connected',channel:'one'})
  }
  return {remote,gateway,client,server,wire}
}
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
