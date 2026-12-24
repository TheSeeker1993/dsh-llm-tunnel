import assert from 'node:assert/strict'
import test from 'node:test'
import {catalogFor,createRemote,provider} from './adapter.js'
import {routeAttachments} from './index.js'

const peer='100.64.1.1'
const row=id=>({id,label:'Same',provider:'chatgpt-session',models:[{id:'sol',name:'Sol'}]})
const accounts=[row('a'),row('b')]
const key=catalogFor(peer,accounts).rows[0].models[0].id
function fixture(checks={}) {
  const state={state:'connected',features:['ping'],epoch:1,active:0,limit:32}
  const sent=[],checksMade=[]
  const bridge={status:()=>state,close(){},async catalog(){checksMade.push('catalog');return accounts},
    async ping(){checksMade.push('ping');return true},
    async *stream(account){sent.push(account);yield {type:'finish',reason:{kind:'stop'}}}}
  const remote=createRemote(class {},bridge,peer,()=>{},undefined,undefined,{wait:()=>1,...checks})
  const run=signal=>Array.fromAsync(remote.adapter.stream({provider,model:key,signal,messages:[]}))
  return {state,bridge,remote,run,sent,checksMade}
}
test('empty or partial cached catalogs are rechecked without sending any generation to a different account',async()=>{
  const {bridge,state,run,remote,sent,checksMade}=fixture()
  const regular=bridge.catalog
  state.active=32
  let count=0
  bridge.catalog=async()=>[[],[accounts[1]],[accounts[1]]][count++]??regular()
  await run()
  assert.equal(count,4);assert.deepEqual(sent,['a']);assert.deepEqual(checksMade,['catalog','ping'])
  assert.equal(remote.recovery(),null)
})
test('reconnected channel must re-confirm catalog before accepting the exact same model',async()=>{
  const {bridge,state,run,sent,checksMade}=fixture()
  const normal=bridge.ping
  bridge.ping=async()=>{state.epoch++;bridge.ping=normal;return true}
  await run()
  assert.deepEqual(checksMade,['catalog','catalog','ping']);assert.deepEqual(sent,['a'])
})
test('silent socket and failed discovery block prompts, then recover with fresh metadata',async()=>{
  const {bridge,run,sent,remote}=fixture()
  let pings=0,reads=0
  bridge.catalog=async()=>{if(++reads===1)throw Error('SECRET');return accounts}
  bridge.ping=async()=>{assert.equal(sent.length,0);if(++pings===1)throw Error('timeout');return true}
  await run();assert.equal(reads,3);assert.equal(pings,2);assert.deepEqual(sent,['a']);assert.equal(remote.recovery(),null)
})
test('a known route can return after an extended partial outage without using the remaining account',async()=>{
  const {bridge,state,run,sent,remote}=fixture()
  await run();state.epoch++
  let probes=0
  bridge.catalog=async()=> ++probes===20 ? accounts : [accounts[1]]
  await run();assert.equal(probes,20);assert.deepEqual(sent,['a','a']);assert.equal(remote.recovery(),null)
})
test('an absolute deadline releases a hung catalog check without any generation',async()=>{
  const {bridge,run,sent,remote}=fixture({deadlineMs:25})
  const keepAlive=setTimeout(()=>{},1000)
  try {
    bridge.catalog=signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    await assert.rejects(run(),{code:'REMOTE_CATALOG'})
    assert.deepEqual(sent,[]);assert.equal(remote.recovery(),null)
  } finally {clearTimeout(keepAlive)}
})
test('parallel pending agents can cancel separately; offline, login and stale routes never trigger switching',async()=>{
  const {state,run,sent,remote,bridge}=fixture({attempts:2,wait:()=>10})
  state.state='disconnected'
  const stop=new AbortController(),a=run(stop.signal),b=run()
  assert.equal(remote.recovery().waiting,2);assert.equal(remote.recovery().reason,'connection')
  stop.abort();await assert.rejects(a,{name:'AbortError'});state.state='connected'
  await b;assert.deepEqual(sent,['a']);assert.equal(remote.recovery(),null)
  state.state='login';await assert.rejects(run(),{code:'REMOTE_LOGIN'})
  state.state='connected';state.epoch++;bridge.catalog=async()=>[accounts[1]]
  await assert.rejects(run(),{code:'REMOTE_ROUTE'})
  bridge.catalog=async()=>[];await assert.rejects(run(),{code:'REMOTE_CATALOG'})
  assert.deepEqual(sent,['a'])
})
test('close cancels preflight immediately and does not leave a delayed dispatch',async()=>{
  const {state,run,remote,sent}=fixture({wait:()=>60000})
  state.state='restarting';const task=run();remote.close();await assert.rejects(task,{name:'AbortError'})
  assert.equal(remote.recovery(),null);assert.deepEqual(sent,[])
})
test('no retransmission on error after dispatch; preflight remains compatible with older gateways',async()=>{
  const {state,run,sent,bridge,checksMade}=fixture();state.features=[]
  bridge.stream=async function*(id){sent.push(id);throw Error('network error')}
  await assert.rejects(run(),/network error/);assert.deepEqual(sent,['a']);assert.deepEqual(checksMade,['catalog'])
})
test('preflight errors for requests with images preserve codes rather than reporting attachment failures',async()=>{
  const {remote,bridge}=fixture({attempts:1});bridge.ping=async()=>false
  const [chunk]=await Array.fromAsync(routeAttachments({provider,model:key,messages:[{role:'user',content:[{type:'image'}]}]},null,remote.adapter))
  assert.equal(chunk.reason.failure.code,'REMOTE_OFFLINE')
})
