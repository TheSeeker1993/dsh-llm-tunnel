import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {createProviders} from '../gateway/providers.js'
import {createRemote,provider} from '../remote/adapter.js'
import {createBridge,safeFailure} from './bridge.mjs'
import {gatewaySearch} from '../gateway/search.js'
import {installSearch,searchId} from '../remote/search.js'
import {searchInput,searchOutput,feature} from './search.mjs'

const options = {model:'one',messages:[{role:'user',content:[{type:'text',text:'Hi'}]}]}
const end = {type:'finish',reason:{kind:'stop'}}
const accounts = [{id:'slot',label:'A',provider:'chat',models:[{id:'one',name:'One'}]}]
function setup(t,stream, catalog=async()=>accounts, extra={}, home={}, work={}, filter=()=>{}, loadPolicy) {
  const wire=[]
  function pipe() {
    const p = Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}})
    p.event = event=>p.stdout.write(JSON.stringify(event)+'\n')
    p.stdin.once('data',data=>{p.config=JSON.parse(data)})
    return p
  }
  const client=pipe(),server=pipe()
  const remote=createBridge(home, {mode:'remote',peer:'100.64.0.1',loadPolicy},()=>client)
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

const dispatch=(remote,account,system,chatPriority,signal)=>Array.fromAsync(remote.stream(account,{...options,system,chatPriority,signal}))
const lanesWith=(t,stream,loadPolicy)=>setup(t,stream,undefined,{}, {}, {},undefined,loadPolicy)

const query={account:'chatgpt:A',binding:'a'.repeat(64),query:'public version',maxResults:2,budgetMs:1000}
const proved={completed:true,sources:[{url:'https://example.org/release',title:'Release'}]}
test('only confirmed, bounded, public sources survive; no free answer, markup, credentials, dates or local URLs',()=>{
  assert.throws(()=>searchOutput({...proved,completed:false,content:'answer'},3),/UNCONFIRMED/)
  const empty=searchOutput({completed:true,sources:[]},1)
  assert.deepEqual(empty,{completed:true,sources:[],truncated:false})
  const unsafe=['http://127.1','http://[::1]','https://user:pw@example.org','file:///c:/private','data:text/html,test',
    'https://intranet','https://service.local.','https://example.org/?token=test','http://127.0.0.1.nip.io']
  const result=searchOutput({...proved,content:'secret',sources:[...unsafe.map(url=>({url})),...proved.sources,...proved.sources,
    {url:'https://example.com/doc',title:'<script>test</script>',snippet:'Bearer secret',publishedAt:'2026-02-31'},
    {url:'https://example.com/other'}]},2)
  assert.deepEqual(result.sources,[...proved.sources,{url:'https://example.com/doc'}]);assert.equal(result.truncated,true)
  assert.throws(()=>searchOutput({...proved,content:'x'.repeat(131072)},10),/SIZE/)
  for(const patch of [{query:'x'.repeat(4001)},{account:'provider:other'},{binding:'bare'},{maxResults:11},{budgetMs:30000},{query:'a\nb'}]) assert.throws(()=>searchInput({...query,...patch}),/INVALID/)
})
test('old gateway, absent adapter and disabled permission send no unknown operation or generation',async t=>{
  let calls=0
  const {remote,wire}=setup(t,async function*(){calls++})
  await remote.catalog();await assert.rejects(remote.search(query),/OLD_GATEWAY/)
  assert.doesNotMatch(wire.join(''),/public version/)
  const work=gatewaySearch({get:()=>undefined},{})
  assert.equal(work.describe().supported,false);assert.equal(work.capability(query.account).error,'NO_ADAPTER')
  const api={version:1,listSlots:()=>[],searchSlot:async()=>{calls++}}
  await assert.rejects(gatewaySearch({get:()=>api},{}).search(query,new AbortController().signal),/OFF/)
  assert.equal(calls,0)
})
test('same-slot batch is serialized, disconnect clears capability, cancellation and timeout release queues without replay',async t=>{
  const started=[]
  const {remote,gateway,client}=setup(t,null,undefined,{async search(payload,signal){
    started.push(payload.query)
    if (payload.query!=='finish') await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    return proved
  }})
  await remote.catalog();assert.ok(remote.status().features.includes(feature))
  const ctrl=new AbortController(),first=remote.search(query,ctrl.signal),second=remote.search({...query,query:'finish'})
  await nextTurn();assert.deepEqual(started,['public version']);assert.equal(remote.status().queued,1)
  ctrl.abort();await assert.rejects(first,/ABORTED/);assert.deepEqual((await second).sources,proved.sources)
  const keepAlive=setTimeout(()=>{},500);t.after(()=>clearTimeout(keepAlive))
  await assert.rejects(remote.search({...query,budgetMs:15}),/TIMEOUT/);await nextTurn()
  assert.equal(gateway.status().active,0);assert.equal(remote.status().active,0)
  const pending=remote.search(query);await nextTurn();client.event({event:'disconnected'});await assert.rejects(pending,/OFFLINE/)
  client.event({event:'connected',channel:'two'});await assert.rejects(remote.search(query),/OLD_GATEWAY/)
  assert.equal(started.length,4);assert.equal(remote.status().queued,0)
})
test('gateway rejects wrong binding, extra wire controls, duplicate IDs and unconfirmed or oversized replies',async t=>{
  let sent=0
  const {remote,server,wire}=setup(t,null,undefined,{async search(){sent++;return sent===1?{sources:[]}:{...proved,content:'a'.repeat(140000)}}})
  await remote.catalog()
  const msg={v:1,id:'a'.repeat(36),op:'search',...query}
  server.event({channel:'one',data:{...msg,endpoint:'secret'}});await nextTurn();assert.equal(sent,0)
  await assert.rejects(remote.search(query),/UNCONFIRMED/);await assert.rejects(remote.search(query),/SIZE/)
  const frame=wire.map(s=>JSON.parse(s)).find(f=>f.data?.query);server.event(frame);await nextTurn();assert.equal(sent,2)
  assert.doesNotMatch(wire.join(''),/secret|a{1000}/)
})
test('pinned web provider → real JS channel → fake slot service: A and B isolated; no alternate service or chat data',async t=>{
  const calls=[],slots=['A','B'].map(id=>({account:'chatgpt:'+id,generation:id.repeat(16),ready:true}))
  let other=0,registered,hook,load,answer=true,wrong=false
  const api={version:1,listSlots:()=>slots,async searchSlot(input,signal){
    signal.throwIfAborted();calls.push(input);await nextTurn()
    return {account:wrong?'chatgpt:C':input.account,generation:input.generation,completed:answer,content:'ignored',
      sources:[{url:'https://example.org/'+input.account.at(-1),title:input.query}]}
  }}
  const settings={searchEnabled:true},work=gatewaySearch({get:k=>k==='chatgptSlotSearch'?api:null},settings)
  settings.searchSlots=work.describe().slots.map(s=>s.binding)
  const catalog=async()=>slots.map(s=>({id:s.account,label:'alias',provider:'chatgpt-session',models:[{id:'one',name:'One'}],search:work.capability(s.account)}))
  const {remote:bridge,wire}=setup(t,async function*(){other++},catalog,{search:work.search})
  const remote=createRemote(class {},bridge,'100.64.1.1',()=>{})
  const agents=new Map(),table=new Map();table.put=async(k,v)=>table.set(k,v)
  const config={searchProvider:searchId,fetchProvider:'http'}
  const ctx={get:k=>({agents,settings:{describe:()=>[{ns:'web',value:config}]}})[k],effect:f=>f(),on:(k,f)=>{hook=f},
    inject:(_,f)=>{load=f(ctx)},loader:{import:async()=>({})},web:{registerSearchProvider:p=>{registered=p},search(){other++}}}
  const home=installSearch(ctx,remote,bridge,table);await load
  assert.equal(home.snapshot().enabled,false);assert.equal(registered.available(),true);assert.equal(await registered.ready(),true)
  assert.equal(wire.length,0);await assert.rejects(registered.search({query:'one'}),/OFF/)
  await home.save({enabled:true,revision:'initial'});assert.equal(home.snapshot().support,'OK')
  const {rows}=await remote.read()
  for (const [i,id] of ['A','B'].entries()) {
    const route={provider:'llm-remote',model:rows[i].models[0].id}
    agents.set(id,{id,model:{current:()=>route},session:{requestContext:()=>route,seq:0,snapshotEvents:()=>[]}})
  }
  const invoke=(id,q)=>hook({agent:agents.get(id),name:'web_search',signal:new AbortController().signal},()=>registered.search({query:q,llmProvider:'llm-remote',history:'private',token:'sensitive'}))
  const [a,b]=await Promise.all([invoke('A','alpha'),invoke('B','beta')])
  assert.equal(a.sources[0].url,'https://example.org/A');assert.equal(b.sources[0].url,'https://example.org/B')
  assert.deepEqual(calls.map(c=>[c.account,c.query]).sort(),[['chatgpt:A','alpha'],['chatgpt:B','beta']])
  assert.doesNotMatch(wire.join(''),/private|sensitive|ignored/)
  assert.doesNotMatch(JSON.stringify([home.snapshot(),work.describe()]),/chatgpt:|alpha|beta|private|example.org/)
  await assert.rejects(registered.search({query:'absent',llmProvider:'llm-remote'}),/NO_SLOT/)
  config.searchProvider='deepseek-search-api';assert.equal(registered.available(),false);await assert.rejects(invoke('A','denied'),/NOT_PINNED/)
  config.searchProvider=searchId;answer=false;await assert.rejects(invoke('A','unconfirmed'),/UNCONFIRMED/)
  answer=true;wrong=true;await assert.rejects(invoke('A','wrong'),/REVOKED/)
  slots[0].generation='Z'.repeat(16);await assert.rejects(invoke('A','changed'),/REVOKED/)
  settings.searchSlots=work.describe().slots.map(s=>s.binding);await assert.rejects(invoke('A','changed again'),/REVOKED/)
  assert.equal(calls.length,4);assert.equal(other,0)
})
const failure=(code,fields={})=>({type:'finish',reason:{kind:'error',failure:{code,...fields}}})

test('default account reserves the sixth slot for a lead, independent of other accounts and RPC',async t=>{
  const h=hold()
  const {remote,wire}=setup(t,async function*(id,args){yield* h.stream(args.system,args)},undefined,{resets:async()=>({ok:true})})
  await remote.catalog()
  const jobs=Array.from({length:6},(_,i)=>dispatch(remote,'private-account',String(i),'other'))
  jobs.push(dispatch(remote,'private-account','main','lead'),dispatch(remote,'private-account','next','lead'),dispatch(remote,'other','separate'))
  await nextTurn()
  assert.deepEqual(h.started,['0','1','2','3','4','main','separate'])
  assert.deepEqual(remote.status().lanes,[{active:6,queued:2,limit:6,pausedUntil:0},{active:1,queued:0,limit:6,pausedUntil:0}])
  assert.doesNotMatch(JSON.stringify(remote.status()),/private-account/)
  assert.doesNotMatch(wire.join(''),/chatPriority/)
  assert.deepEqual(await remote.resets('chatgpt:x'),{ok:true})
  h.release('0');await nextTurn();assert.equal(h.started.at(-1),'next')
  h.release('main');await nextTurn();assert.equal(h.started.at(-1),'5')
  h.all();await Promise.all(jobs);assert.deepEqual(remote.status().lanes,[])
})

test('limit one still admits agents and caps lead overtakes to three',async t=>{
  const h=hold(), {remote}=lanesWith(t,async function*(id,args){yield* h.stream(args.system,args)},()=>({max:1,heavy:1,adaptive:true}))
  const jobs=['first','agent','lead1','lead2','lead3','lead4'].map(id=>dispatch(remote,'slot',id,id.startsWith('lead')?'lead':undefined))
  await nextTurn()
  for (const id of ['first','lead1','lead2','lead3','agent','lead4']) {
    assert.equal(h.started.at(-1),id);h.release(id);await nextTurn()
  }
  await Promise.all(jobs);assert.deepEqual(remote.status().lanes,[])
})

test('changing account and heavy caps drains pending work without preempting active streams',async t=>{
  const h=hold();let policy={max:2,heavy:1,adaptive:false}
  const {remote}=lanesWith(t,async function*(id,args){yield* h.stream(args.system,args)},()=>policy)
  const jobs=Array.from({length:4},(_,i)=>Array.fromAsync(remote.stream('slot',{...options,system:String(i),messages:Array(400).fill(options.messages[0])})))
  await nextTurn();assert.deepEqual(h.started,['0'])
  policy={max:4,heavy:3,adaptive:false};remote.refreshPolicy();await nextTurn()
  assert.deepEqual(h.started,['0','1','2'])
  policy={max:1,heavy:1,adaptive:false};remote.refreshPolicy()
  assert.deepEqual(remote.status().lanes,[{active:3,queued:1,limit:1,pausedUntil:0}])
  h.release('0');h.release('1');await nextTurn();assert.equal(h.started.length,3)
  h.release('2');await nextTurn();assert.equal(h.started.at(-1),'3')
  h.all();await Promise.all(jobs)
})

test('one reduction per admission wave, server delay, staggered restart and gradual recovery',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:100000})
  const started=[]
  const {remote}=setup(t,async function*(id,args){
    started.push(args.system)
    if(args.system==='first') yield failure('RATE_LIMIT',{providerRetryAfterMs:3000})
    else if(args.system==='sibling') yield failure('SERVER',{providerRetryAfterMs:5000})
    else if(args.system==='next') yield failure('TRANSPORT')
    else yield end
  })
  const send=key=>dispatch(remote,'private',key)
  const tick=async ms=>{t.mock.timers.tick(ms);await nextTurn()}
  await Promise.all(['first','sibling','old-success'].map(send))
  assert.deepEqual(remote.status().lanes,[{active:0,queued:0,limit:3,pausedUntil:105000}])
  const jobs=['probe','next','recover1','recover2','recover3'].map(send)
  await dispatch(remote,'unrelated','outside');await remote.catalog()
  await tick(4999);assert.deepEqual(started,['first','sibling','old-success','outside'])
  await tick(1);assert.equal(started.at(-1),'probe')
  await tick(499);assert.equal(started.at(-1),'probe')
  await tick(1);assert.equal(started.at(-1),'next')
  assert.deepEqual(remote.status().lanes,[{active:0,queued:3,limit:1,pausedUntil:109500}])
  await tick(3999);assert.equal(started.at(-1),'next')
  await tick(1);assert.equal(started.at(-1),'recover1')
  await tick(500);assert.equal(remote.status().lanes[0].limit,1)
  await tick(500);await Promise.all(jobs);assert.equal(remote.status().lanes[0].limit,2)
  for(let i=0;i<12;i++){await tick(500);await send('ok')}
  await tick(500);assert.deepEqual(remote.status().lanes,[])
  assert.equal(started.length,21)
})

test('stale failures, canceled jobs and reconnect cannot downgrade fresh settings or replay requests',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:200000})
  let adaptive=true, count=0
  const gate=Promise.withResolvers()
  const {remote,client}=lanesWith(t,async function*(id,args){
    count++
    if(args.system==='late') {await gate.promise;yield failure('TIMEOUT',{providerRetryAfterMs:50000});return}
    yield failure('TIMEOUT')
  },()=>({max:6,heavy:2,adaptive}))
  const send=(key,signal)=>dispatch(remote,'a',key,'lead',signal)
  const late=send('late');await send('first')
  const stop=new AbortController(), canceled=send('cancel',stop.signal), queued=send('pending')
  stop.abort();await assert.rejects(canceled,{name:'AbortError'})
  adaptive=false;remote.refreshPolicy();await queued;assert.equal(count,3)
  adaptive=true;remote.refreshPolicy();gate.resolve();await late
  assert.deepEqual(remote.status().lanes,[])
  await send('degrade');assert.equal(remote.status().lanes[0].limit,3)
  const abandoned=send('abandoned');client.event({event:'disconnected'});await assert.rejects(abandoned,/Нет связи/)
  client.event({event:'connected',channel:'two'});t.mock.timers.tick(100000);await nextTurn()
  assert.equal(count,4);assert.deepEqual(remote.status().lanes,[])
})

test('catalog errors wait on their own step without freezing other models on the same account',async t=>{
  const {remote}=setup(t,async function*(id,args){yield args.system==='catalog'?failure('CATALOG_TIMEOUT'):end})
  const [first]=await dispatch(remote,'A','catalog')
  assert.equal(first.reason.failure.providerRetryAfterMs,11000)
  assert.deepEqual(remote.status().lanes,[])
  assert.deepEqual(await dispatch(remote,'A','standard'),[end])
})

test('diagnostic counters isolate offload, cancellation and recovered failures within one step and route',async t=>{
  const {remote,gateway,wire}=lanesWith(t,async function*(id,args){
    assert.equal(args.stepToken,undefined)
    if (args.system==='partial') {yield {type:'text-delta',text:'x',index:0};yield failure('TRANSPORT')}
    else if (args.system==='offload') yield failure('IMAGE_OFFLOAD_REQUIRED',{offloadImages:10})
    else if (args.system==='catalog') yield failure('CATALOG_TIMEOUT')
    else if (args.system==='abort') yield {type:'finish',reason:{kind:'aborted',failure:{code:'ABORTED'}}}
    else yield end
  },()=>({adaptive:false}))
  await remote.catalog()
  const token='c'.repeat(32)
  const send=(system,stepToken=token,account='a',model='one')=>Array.fromAsync(remote.stream(account,{...options,model,system,stepToken,sessionId:'private-id'}))
  const stats=()=>gateway.status().diagnostics
  await send('offload');await send('abort','d'.repeat(32));await send('partial');await send('catalog')
  let d=stats();assert.equal(d.failed,2);assert.equal(d.aborted,1);assert.equal(d.offloads,1)
  assert.equal(d.errors.length,2);assert.equal(d.offloadEvents[0].offloadImages,10)
  assert.equal(d.errors[0].retryAfterMs,11000);assert.equal(d.errors[1].partial,true)
  await send('ok','b'.repeat(32));await send('ok',token,'b');await send('ok',token,'a','other')
  assert.equal(stats().recovered,0)
  await send('ok');await send('ok');d=stats()
  assert.equal(d.completed,5);assert.equal(d.recovered,2);assert.ok(d.errors.every(row=>row.recoveredAt>=row.time))
  assert.ok(!JSON.stringify(d).includes(token));assert.ok(!wire.join('').includes('private-id'))
})

test('old peers, fake tokens, reconnect and a later independent success cannot claim recovery',async t=>{
  const {remote,gateway,client,server,wire}=lanesWith(t,async function*(id,args){yield args.system==='bad'?failure('TIMEOUT'):end},()=>({adaptive:false}))
  const send=(system,stepToken)=>Array.fromAsync(remote.stream('a',{...options,system,stepToken}))
  const key='1'.repeat(32)
  await send('bad',key);await send('ok',key)
  await remote.catalog();await send('bad','not-a-token');await send('ok','not-a-token')
  assert.ok(!wire.join('').includes('stepToken'))
  await send('bad',key)
  for (const p of [client,server]) p.event({event:'connected',channel:'two'})
  await remote.catalog();await send('ok',key)
  assert.equal(gateway.status().diagnostics.recovered,0)
})

test('nested network exceptions are classified without leaking secrets or overriding auth',()=>{
  for (const [code,result] of [['UND_ERR_SOCKET','TRANSPORT'],['ECONNRESET','TRANSPORT'],['UND_ERR_HEADERS_TIMEOUT','TIMEOUT']]) {
    const raw=Object.assign(new TypeError('secret'),{cause:{code,message:'secret'}})
    assert.equal(safeFailure(raw).code,result);assert.doesNotMatch(JSON.stringify(safeFailure(raw)),/secret/)
    assert.equal(safeFailure({...raw,status:401}).code,'AUTH')
    assert.equal(safeFailure({...raw,code:'QUOTA'}).code,'QUOTA')
  }
  assert.equal(safeFailure({status:425}).code,'SERVER')
})

test('legacy peers cannot trigger repeated permanent offloads',async t=>{
  const {remote}=setup(t,async function*(){yield failure('IMAGE_OFFLOAD_REQUIRED',{offloadImages:10})},undefined,{}, {}, {},msg=>delete msg.imageOffload)
  const [finish]=await run(remote,'slot')
  assert.equal(finish.reason.failure.code,'IMAGE_LIMIT')
  assert.equal(finish.reason.failure.offloadImages,undefined)
})

test('thrown DSH offload failures use the nested count, not the wrapper',async t=>{
  const {remote,wire}=setup(t,async function*(id,args){
    const code='IMAGE_OFFLOAD_REQUIRED'
    throw Object.assign(Error('secret'),{code,failure:{code,offloadImages:Number(args.system),message:'secret',token:'secret'}})
  })
  for (const n of [10,0,500]) {
    const [finish]=await dispatch(remote,'slot',String(n))
    assert.equal(finish.reason.failure.code,n===10?'IMAGE_OFFLOAD_REQUIRED':'IMAGE_LIMIT')
    assert.equal(finish.reason.failure.offloadImages,n===10?10:undefined)
  }
  assert.doesNotMatch(wire.join(''),/secret/)
  assert.deepEqual(remote.status().lanes,[])
})

test('offload and permanent failures never degrade account throughput or relay arbitrary fields',async t=>{
  const {remote,wire}=setup(t,async function*(id,args){yield failure(args.system,{offloadImages:8,message:'secret'})})
  for (const code of ['IMAGE_OFFLOAD_REQUIRED','CONTEXT_WINDOW_EXCEEDED','QUOTA','AUTH','INVALID_REQUEST','CONTENT_FILTER','ABORTED']) {
    const [finish]=await dispatch(remote,'slot',code)
    assert.equal(finish.reason.failure.code,code)
    assert.equal(finish.reason.failure.offloadImages,code==='IMAGE_OFFLOAD_REQUIRED'?8:undefined)
    assert.deepEqual(remote.status().lanes,[])
  }
  assert.doesNotMatch(wire.join(''),/secret/)
  for(const offloadImages of [undefined,null,0,-1,'1',1.5,129,Infinity,{}]) {
    const result=safeFailure({code:'IMAGE_OFFLOAD_REQUIRED',offloadImages})
    assert.equal(result.code,'IMAGE_LIMIT');assert.ok(!('offloadImages' in result))
  }
  for(const offloadImages of [1,128]) {
    const result=safeFailure({code:'IMAGE_OFFLOAD_REQUIRED',offloadImages})
    assert.equal(result.code,'IMAGE_OFFLOAD_REQUIRED');assert.equal(result.offloadImages,offloadImages)
  }
})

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
  assert.equal(gateway.status().diagnostics.aborted,1);assert.equal(gateway.status().diagnostics.failed,0)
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
  const {remote}=setup(t,async function*(){yield end},undefined,{},home)
  await remote.catalog()
  const start=(name,signal)=>Array.fromAsync(remote.stream('a',{...options,signal,messages:[{role:'user',content:[0,1].map(i=>({type:'image',attachment:{attachmentId:'sha256:'+String(i).repeat(64),mediaType:'image/png',bytes:40*1024*1024,name}}))}]}))
  const first=start('first'),second=start('second',ctrl.signal)
  await nextTurn();assert.deepEqual(reads,['first']);assert.deepEqual(counts(remote),[1,1,32])
  // The pending oversized history cannot block a different account's small
  // request, and the budget still prevents a second attachment read.
  assert.deepEqual(await run(remote,'another-account'),[end]);assert.deepEqual(reads,['first'])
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
  const [failed]=await Array.fromAsync(remote.stream('a',options))
  assert.equal(failed.reason.failure.code,'GATEWAY_STREAM')
  assert.doesNotMatch(wire.join(''),/SECRET/)
})
test('preserve DSH failure semantics and bounded retry signals without raw provider data',()=>{
  for (const code of ['AUTH','QUOTA','CONTEXT_WINDOW_EXCEEDED','SERVER','TIMEOUT','ABORTED','INVALID_REQUEST',
    'EMPTY_RESPONSE','RATE_LIMIT','TRANSPORT','PI_AI_ERROR','UNKNOWN_MODEL','REASONING_DEADLINE_EXCEEDED']) {
    assert.equal(safeFailure({code}).code,code)
  }
  for(const [status,code] of [[401,'AUTH'],[403,'AUTH'],[429,'RATE_LIMIT'],[408,'TIMEOUT'],[503,'SERVER'],[413,'REQUEST_TOO_LARGE'],[400,'INVALID_REQUEST']]) {
    const failure=safeFailure({code:'UNKNOWN',status,message:'SECRET',providerRetryAfterMs:4031.3,requestId:'SECRET'})
    assert.equal(failure.code,code);assert.equal(failure.status,status);assert.equal(failure.providerRetryAfterMs,4032)
    assert.doesNotMatch(JSON.stringify(failure),/SECRET/)
  }
  assert.equal(safeFailure({code:'QUOTA',status:429}).code,'QUOTA')
  assert.equal(safeFailure({code:'insufficient_quota',status:429}).code,'QUOTA')
  assert.equal(safeFailure({status:400,code:'SERVER'}).code,'INVALID_REQUEST')
  assert.equal(safeFailure({status:500},'aborted').code,'ABORTED')
  for(const code of ['constructor','__proto__','secret-token',null]) {
    const result=safeFailure({code,status:123456,providerRetryAfterMs:Infinity,message:'SECRET'})
    assert.equal(result.code,'REMOTE_UNCLASSIFIED');assert.equal(result.status,undefined);assert.equal(result.providerRetryAfterMs,undefined)
  }
  for(const [message,code] of [['context_length_exceeded','CONTEXT_WINDOW_EXCEEDED'],['too many images','IMAGE_LIMIT'],
    ['invalid_image_format','INVALID_IMAGE'],['content_policy_violation','CONTENT_FILTER'],['payload too large','REQUEST_TOO_LARGE']]) {
    assert.equal(safeFailure({message,code:'INVALID_REQUEST',status:400}).code,code)
  }
})
test('correlate gateway and client errors, never retain raw data or retry a call',async t=>{
  let count=0
  const {remote,gateway,wire}=lanesWith(t,async function*(){
    count++
    if(count===1) throw Object.assign(Error('SECRET'),{code:'ECONNRESET'})
    yield {type:'finish',reason:{kind:'error',failure:{code:'CONTEXT_WINDOW_EXCEEDED',message:'SECRET',requestId:'SECRET'}}}
  },()=>({adaptive:false}))
  for(let i=0;i<34;i++) {
    const [finish]=await run(remote,'slot')
    const failure=finish.reason.failure, row=gateway.status().diagnostics.errors[0]
    assert.equal(failure.code,i===0?'TRANSPORT':'CONTEXT_WINDOW_EXCEEDED')
    assert.equal(row.code,failure.code);assert.ok(failure.message.includes(row.ref));assert.equal(row.messageCount,1)
  }
  assert.equal(count,34);assert.equal(gateway.status().diagnostics.failed,34);assert.equal(gateway.status().diagnostics.errors.length,32)
  assert.doesNotMatch(JSON.stringify(gateway.status())+wire.join(''),/SECRET/)
})

function largeHistory() {
  const total=3098335, barrier=Promise.withResolvers(), arrived=Promise.withResolvers()
  const home={attachments:{async readImage(ref){const data=Buffer.alloc(ref.bytes,1);data.set([255,216,255]);return {data}}}}
  const work={attachments:{async saveImages(inputs){return inputs.map(({data})=>({attachmentId:'local-only',bytes:data.length}))}}}
  const messages=Array.from({length:591},(_,i)=>({role:'tool',content:[i<53 ? {type:'image',attachment:{
    attachmentId:'sha256:'+i.toString(16).padStart(64,'0'),mediaType:'image/jpeg',bytes:Math.floor(total/53)+(i<total%53?1:0)}}:{type:'text',text:'a'.repeat(675)}]}))
  return {total,barrier,arrived,home,work,messages}
}
test('591 messages with 53 synthetic images alongside 40 other requests arrive intact', {timeout:15000},async t=>{
  const {total,barrier,arrived,home,work,messages}=largeHistory()
  let received,started=0
  const {remote,gateway,wire}=setup(t,async function*(id,args){
    if(id==='large') received=args.messages
    if(++started===32) arrived.resolve()
    await barrier.promise;yield end
  },undefined,{async validateMedia(){},withImages:(_,dispatch)=>dispatch(work)},home,work)
  await remote.catalog()
  const jobs=[Array.fromAsync(remote.stream('large',{...options,messages})),...Array.from({length:40},(_,i)=>run(remote,i))]
  await arrived.promise
  assert.deepEqual(counts(remote),[32,9,32]);assert.equal(received.length,591)
  const images=received.flatMap(m=>m.content).filter(b=>b.type==='image')
  assert.equal(images.length,53);assert.equal(images.reduce((n,b)=>n+b.attachment.bytes,0),total)
  assert.ok(wire.filter(s=>JSON.parse(s).data.op==='part').length>=4)
  barrier.resolve();await Promise.all(jobs)
  assert.equal(gateway.status().diagnostics.completed,41);assert.equal(gateway.status().diagnostics.failed,0)
})

test('12 large histories on three accounts drain without cross-talk or duplicate dispatch', {timeout:25000},async t=>{
  const {total,barrier,arrived,home,work,messages}=largeHistory()
  const started=[],active=new Map()
  const {remote,gateway,wire}=setup(t,async function*(id,args){
    active.set(id,(active.get(id)??0)+1)
    started.push({id,key:args.system,count:args.messages.length,bytes:args.messages.reduce((n,m)=>n+(m.content[0].attachment?.bytes??0),0),
      concurrent:active.get(id),all:[...active.values()].reduce((a,b)=>a+b,0)})
    if(started.length===4) arrived.resolve()
    await barrier.promise;await nextTurn();active.set(id,active.get(id)-1)
    yield {type:'text-delta',text:args.system,index:0};yield end
  },undefined,{async validateMedia(){},withImages:(_,dispatch)=>dispatch(work)},home,work)
  await remote.catalog()
  const jobs=Array.from({length:12},(_,i)=>Array.fromAsync(remote.stream(String(i%3),{...options,messages,system:`job-${i}`})))
  await arrived.promise;assert.deepEqual(counts(remote),[4,8,32]);barrier.resolve()
  const result=await Promise.all(jobs)
  assert.equal(started.length,12)
  for (const [i,chunks] of result.entries()) {
    assert.equal(chunks[0].text,`job-${i}`);assert.equal(chunks[1].reason.kind,'stop')
    const r=started.find(r=>r.key===`job-${i}`)
    assert.equal(r.id,String(i%3));assert.equal(r.count,591);assert.equal(r.bytes,total)
    assert.ok(r.concurrent<=2 && r.all<=4)
  }
  assert.ok(wire.every(line=>Buffer.byteLength(line)<5*1024*1024))
  assert.equal(gateway.status().diagnostics.completed,12);assert.deepEqual(counts(remote),[0,0,32])
})

test('heavy requests respect both limits, small jobs pass and cancellation releases the slot',async t=>{
  const h=hold(), {remote}=setup(t,async function*(id,args){yield* h.stream(args.system,args)})
  await remote.catalog()
  const start=(id,signal)=>Array.fromAsync(remote.stream(id[0],{...options,system:id,signal,messages:Array(400).fill(options.messages[0])}))
  const stop=new AbortController(), first=start('A1',stop.signal)
  const jobs=['A2','A3','B1','B2','C1'].map(id=>start(id))
  jobs.push(Array.fromAsync(remote.stream('A',{...options,system:'small'})))
  await nextTurn();assert.deepEqual(h.started,['A1','A2','B1','B2','small'])
  assert.equal(remote.status().heavyActive,4);assert.equal(remote.status().heavyQueued,2)
  stop.abort();await assert.rejects(first,{name:'AbortError'});await nextTurn();assert.equal(h.started.at(-1),'A3')
  h.release('B1');await nextTurn();assert.equal(h.started.at(-1),'C1');h.all();await Promise.all(jobs)
  assert.equal(remote.status().heavyActive,0);assert.equal(remote.status().heavyQueued,0)
})
test('gateway responds to pings at full load without model calls or account metadata',async t=>{
  const h=hold(), {remote,gateway,wire}=setup(t,h.stream)
  assert.equal(await remote.ping(),false);await remote.catalog()
  const jobs=Array.from({length:32},(_,i)=>run(remote,i));await nextTurn()
  assert.equal(await remote.ping(),true)
  assert.deepEqual(counts(gateway),[32,0,32]);assert.equal(h.started.length,32)
  const frames=wire.map(s=>JSON.parse(s).data).filter(d=>d.op==='ping')
  assert.equal(frames.length,2);assert.deepEqual(Object.keys(frames[0]).sort(),['id','op','v'])
  h.all();await Promise.all(jobs)
})
test('a catalog network failure is distinct from authentication or model access denial',()=>{
  for (const raw of [{code:'CATALOG_NETWORK'},{code:'UNKNOWN',message:'CATALOG_NETWORK'},{code:'CATALOG_TIMEOUT'}]) {
    const f=safeFailure(raw);assert.match(f.code,/^CATALOG_(NETWORK|TIMEOUT)$/);assert.equal(f.providerRetryAfterMs,11000)
  }
  assert.equal(safeFailure({code:'CATALOG_NETWORK',providerRetryAfterMs:24000}).providerRetryAfterMs,24000)
  assert.equal(safeFailure({code:'CATALOG_NETWORK',status:403}).code,'AUTH')
  assert.equal(safeFailure({code:'UNKNOWN',message:'CATALOG_NETWORK secret'}).code,'REMOTE_UNCLASSIFIED')
  assert.equal(safeFailure({code:'CATALOG_ACCOUNT_CHANGED'}).code,'REMOTE_ROUTE')
  for (const code of ['CATALOG_NETWORK','CATALOG_TIMEOUT']) {
    const next=safeFailure({code:'DISCOVERY_FAILED',message:`${code}: private detail`})
    assert.equal(next.code,code);assert.equal(next.providerRetryAfterMs,11000)
    assert.doesNotMatch(JSON.stringify(next),/private/)
  }
  assert.equal(safeFailure({code:'DISCOVERY_FAILED',message:'no access'}).code,'DISCOVERY_FAILED')
  assert.equal(safeFailure({code:'UNKNOWN',message:'CATALOG_ACCOUNT_CHANGED'}).code,'REMOTE_ROUTE')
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
