import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import test from 'node:test'
import {createBridge} from './bridge.mjs'
import {supervise} from './supervisor.mjs'

const offline = {message:'Нет связи с удалённым шлюзом. Запрос не повторён.'}
function clock(t) {
  t.mock.timers.enable({apis:['Date','setTimeout'], now:1700000000000})
  return async ms => {
    t.mock.timers.tick(ms)
    // Let exit, shutdown and deferred retry promises settle before advancing.
    await Promise.resolve()
    await Promise.resolve()
  }
}
function helper(state='connected') {
  const exit = Promise.withResolvers()
  return {
    state, epoch:1, exited:exit.promise, exit:exit.resolve, closes:0, calls:[],
    status(labelFor) { return {state:this.state, epoch:this.epoch, label:labelFor?.('slot'), limit:32} },
    close() { this.closes++; this.state='closed'; this.exit() },
    catalog(...args) { this.calls.push(['catalog',...args]); return ['slot'] },
    ping(...args) { this.calls.push(['ping',...args]); return 'pong' },
    resets(...args) { this.calls.push(['resets',...args]); return 4 },
    reset(...args) { this.calls.push(['reset',...args]); return 'ok' },
    refreshPolicy() { this.calls.push(['refresh']) },
    async *stream(...args) { this.calls.push(['stream',...args]); yield {type:'finish'} },
  }
}

test('preserves receiver, signal, RPC results, policy hook and channel epochs',async t=>{
  clock(t)
  const h=helper(), s=supervise(()=>h)
  t.after(()=>s.close())
  const sig=new AbortController().signal, confirm={action:'cancel'}, options={signal:sig}
  const first=s.status(id=>`name:${id}`)
  assert.equal(first.label,'name:slot'); assert.equal(first.limit,32)
  assert.equal(s.status().epoch,first.epoch)
  assert.throws(()=>s.status(()=>{ throw Error('UI') }),/UI/)
  assert.equal(h.closes,0)
  h.epoch++
  const second=s.status().epoch
  assert.notEqual(first.epoch,second); assert.equal(s.status().epoch,second)
  assert.deepEqual(await s.catalog(sig),['slot']);assert.equal(await s.ping(sig),'pong')
  assert.equal(await s.resets('slot',sig),4); assert.equal(await s.reset('slot',confirm,sig),'ok')
  assert.deepEqual(await Array.fromAsync(s.stream('slot',options)),[{type:'finish'}]);s.refreshPolicy()
  assert.deepEqual(h.calls,[['catalog',sig],['ping',sig],['resets','slot',sig],['reset','slot',confirm,sig],['stream','slot',options],['refresh']])
})

test('one fake day of login, ready, disconnected and reconnect never replaces tsnet',async t=>{
  const tick=clock(t), h=helper()
  let starts=0
  const s=supervise(()=>{starts++;return h})
  for (const state of ['starting','login','ready','disconnected','connected','disconnected']) {
    h.state=state
    for (let second=0;second<4*3600;second++) t.mock.timers.tick(1000)
    assert.equal(s.status().state,state)
  }
  assert.equal(starts,1);assert.equal(h.closes,0)
  await s.close();await s.close(); await tick(86400000)
  assert.equal(h.closes,1);assert.equal(s.status().state,'closed');assert.equal(starts,1)
})

test('sync launch failures use bounded delays, no leaked error text or queued work',async t=>{
  const tick=clock(t)
  let starts=0
  const s=supervise(()=>{starts++;throw Error('SECRET')})
  let lastEpoch
  for(const ms of [1000,2000,4000,8000,16000,32000,60000,60000]) {
    const snapshot=s.status(), before=starts
    assert.deepEqual(snapshot,{state:'restarting',epoch:snapshot.epoch,restartAt:Date.now()+ms,restarts:starts-1})
    assert.notEqual(snapshot.epoch,lastEpoch);lastEpoch=snapshot.epoch
    await tick(ms-1);assert.equal(starts,before);assert.equal(s.status().epoch,lastEpoch)
    await tick(1);assert.equal(starts,before+1)
  }
  await s.close();await tick(86400000);assert.equal(starts,9)
})

test('errors and unexpected close are detected without UI polls; a stable minute resets backoff',async t=>{
  const tick=clock(t), runs=[]
  const s=supervise(()=>{const h=helper();runs.push(h);return h})
  t.after(()=>s.close())
  const before=s.status().epoch
  runs[0].state='error'
  await tick(1000);assert.equal(runs[0].closes,1)
  const failed=s.status();assert.equal(failed.state,'restarting');assert.notEqual(failed.epoch,before)
  await tick(1000);assert.equal(runs.length,2)
  assert.notEqual(s.status().epoch,failed.epoch);assert.notEqual(s.status().epoch,before)
  runs[1].state='closed';await tick(1000)
  assert.equal(s.status().restartAt,Date.now()+2000)
  await tick(2000);assert.equal(runs.length,3)
  await tick(60000)
  runs[2].exit();await tick(0)
  assert.equal(s.status().restartAt,Date.now()+1000)
  await tick(1000);assert.equal(s.status().restarts,3);assert.equal(runs.length,4)
})

test('waits for actual process termination even after the timer and close handler have returned',async t=>{
  const tick=clock(t), first=helper('error'), second=helper()
  let starts=0
  first.close=()=>{first.closes++}
  const s=supervise(()=>++starts===1?first:second)
  t.after(()=>s.close())
  await tick(86400000);assert.equal(starts,1);assert.equal(first.closes,1)
  first.exit();await tick(0);assert.equal(starts,2);assert.equal(s.status().state,'connected')
  await tick(5000);assert.equal(starts,2)
})

test('disposal during deferred process exit prevents a pending restart',async t=>{
  const tick=clock(t), h=helper('closed')
  h.close=()=>{h.closes++}
  let starts=0
  const s=supervise(()=>{starts++;return h})
  await tick(1000)
  const shutdown=s.close();assert.equal(shutdown,h.exited)
  h.exit();await shutdown;await tick(86400000)
  assert.equal(starts,1);assert.equal(h.closes,1)
  assert.equal(s.status().state,'closed');await assert.rejects(s.ping(),offline)
})

test('no forwarding of old iterators, failed streams, paid resets or requests made during downtime',async t=>{
  const tick=clock(t), first=helper(), second=helper()
  const stopped=Promise.withResolvers()
  first.reset=async()=>{first.calls.push('consume');await stopped.promise;throw Error('unknown outcome')}
  first.stream=async function*(){first.calls.push('started');yield 1;throw Error('interrupted')}
  first.catalog=()=>{throw Error('catalog failure')}
  first.close=()=>{stopped.resolve();first.exit()}
  let starts=0
  const s=supervise(()=>++starts===1?first:second)
  t.after(()=>s.close())
  await assert.rejects(s.catalog(),/catalog failure/);await tick(3000);assert.equal(starts,1)
  const outcome=assert.rejects(s.reset('slot',{action:'consume'}),/unknown outcome/)
  const untouched=s.stream('slot',{}), active=s.stream('slot',{})
  assert.equal((await active.next()).value,1)
  first.state='error';assert.equal(s.status().state,'restarting');await outcome
  const during=s.stream('slot',{})
  for (const method of ['catalog','ping','reset','resets']) await assert.rejects(s[method](),offline)
  s.refreshPolicy();await tick(1000)
  assert.equal(s.status().state,'connected')
  await assert.rejects(untouched.next(),offline);await assert.rejects(during.next(),offline)
  await assert.rejects(active.next(),/interrupted/)
  assert.deepEqual(first.calls,['consume','started']);assert.deepEqual(second.calls,[])
  assert.deepEqual(await s.catalog(),['slot'])
})

test('real bridge discards queued and live streams, waits for helper close, never replays to new pipe',async t=>{
  const tick=clock(t), helpers=[]
  const s=supervise(()=>createBridge({}, {mode:'remote',peer:'100.64.1.1'},()=>{
    const p=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null,pid:1,kill(){this.killed=true},sent:[]})
    p.stdin.on('data',buf=>{const {data}=JSON.parse(buf);if(data)p.sent.push(data.op)})
    p.event=(event,channel)=>p.stdout.write(JSON.stringify({event,channel})+'\n')
    helpers.push(p);return p
  }))
  const first=helpers[0]
  first.event('connected','one')
  const request=()=>s.stream('slot',{model:'test',messages:[]})
  const old=request()
  first.event('disconnected');first.event('connected','two')
  await assert.rejects(old.next(),offline)
  const pending=Promise.allSettled(Array.from({length:8},()=>request().next()))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(s.status().queued,3);assert.equal(first.sent.length,5)
  first.event('error');await tick(1000)
  assert.ok((await pending).every(r=>r.status==='rejected'))
  await tick(3000);assert.ok(first.killed);assert.equal(helpers.length,1)
  first.emit('exit',1);await tick(1000);assert.equal(helpers.length,1)
  first.emit('close',1);await tick(0);assert.equal(helpers.length,2)
  const second=helpers[1]
  second.event('connected','three')
  assert.equal(s.status().active,0);assert.equal(s.status().queued,0);assert.deepEqual(second.sent,[])
  const stopped=s.close();second.emit('exit',0);second.emit('close',0);await stopped
  await tick(86400000);assert.equal(helpers.length,2)
})
