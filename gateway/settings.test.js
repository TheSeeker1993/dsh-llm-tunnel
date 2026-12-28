import assert from 'node:assert/strict'
import test from 'node:test'
import { installSettings } from './settings.js'
import { apply, inject } from './index.js'

const defaults = { enabled: false, peer: '', allowedProviders: [] }
function fixture() {
  let route, cleanup, saved, closed = false
  const entry = {}
  const editor = { async edit(target, change) {
    assert.equal(target, entry)
    saved = change({ retained: 42 })
  } }
  const ctx = {
    llm: { listProviders: () => [] },
    connection: { fetch: { register(r) { route = r } } },
    effect(fn) { cleanup = fn() }, fiber: { entry },
    get(key) { assert.equal(key, 'configEditor'); return editor },
  }
  function get() { return route.fetch(new Request('https://localhost' + route.path)) }
  function post(nonce, body, type = 'application/json') {
    return route.fetch(new Request('https://localhost' + route.path, {
      method: 'POST', headers: { 'x-dsh-gateway': nonce, 'content-type': type }, body: JSON.stringify(body),
    }))
  }
  return { ctx, get, post, editor, saved: () => saved, close: () => cleanup(),
    bridge: { status: () => ({ state: 'ready' }), close: () => { closed = true } }, closed: () => closed }
}

test('default apply starts neither providers nor transport and projects only known fields', async () => {
  const f = fixture()
  assert.deepEqual(inject, ['llm', 'connection', 'attachments', 'loader'])
  apply(f.ctx, { unknown: 'sensitive' })
  const res = await f.get()
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const { settings, status } = await res.json()
  assert.deepEqual(settings, defaults)
  assert.equal(status.state, 'closed')
  assert.throws(() => apply(f.ctx, { enabled: 'true' }), /invalid/)
  assert.throws(() => apply(f.ctx, { enabled: true, peer: '192.168.3.8' }), /badPeer/)
})

test('slot search permission is opt-in, bound to the current generation, and absent without the optional service',async()=>{
  const f=fixture(),get=f.ctx.get
  let generation='A'.repeat(16)
  const api={version:1,listSlots:()=>[{account:'chatgpt:A',generation,ready:true}],searchSlot:async()=>assert.fail()}
  f.ctx.get=k=>k==='chatgptSlotSearch'?api:get(k)
  apply(f.ctx,{})
  const {nonce,search,settings}=await (await f.get()).json()
  assert.equal(search.supported,true);assert.equal(settings.searchEnabled,undefined)
  assert.doesNotMatch(JSON.stringify(search),/chatgpt:|AAAAAAAAAAAAAAAA/)
  const next={...defaults,searchEnabled:true,searchSlots:[search.slots[0].binding]}
  assert.equal((await f.post(nonce,next)).status,200)
  generation='B'.repeat(16)
  assert.equal((await f.post(nonce,next)).status,400)
  f.ctx.get=get
  assert.equal((await f.post(nonce,next)).status,400)
  assert.equal((await f.get()).ok,true)
})

test('a revoked last search slot cannot block stopping or unpairing a live gateway',async()=>{
  const f=fixture(), peer='100.64.1.2'
  const live={...defaults,enabled:true,peer,searchEnabled:true,searchSlots:['a'.repeat(64)]}
  installSettings(f.ctx,live,()=>f.bridge)
  const {nonce}=await (await f.get()).json()
  assert.equal((await f.post(nonce,live)).status,400)
  for (const change of [{enabled:false},{peer:''}]) {
    assert.equal((await f.post(nonce,{...live,...change,searchSlots:[]})).status,200)
    assert.deepEqual(f.saved(),{retained:42,...defaults,enabled:true,peer,...change})
  }
})

test('multi-client settings accept exact distinct Tailscale addresses only, with bounded sanitized status',async()=>{
  const f=fixture(),ip='100.74.1.1',peers=['100.64.0.0','100.127.255.255']
  const live={...defaults,enabled:true,peers}
  f.bridge.status=()=>({state:'connected',ip,clients:[
    {peer:'100.64.3.2',active:1},{peer:peers[0],active:3,channel:'secret'},
    {peer:peers[0],active:4},{peer:peers[1],active:-1},null,
  ]})
  installSettings(f.ctx,live,actual=>{assert.deepEqual(actual,live);return f.bridge})
  const {nonce,status,settings}=await (await f.get()).json()
  assert.deepEqual(settings,live)
  assert.deepEqual(status.clients,[{peer:peers[0],active:3}])
  for (const bad of [null,'100.64.1.1',{},[null],[''],[peers[0],peers[0]],['100.64.1.01'],['100.64.0.0/10'],
      ['100.128.0.0'],['127.0.0.1'],['::ffff:100.64.1.1'],[ip],Array.from({length:9},(_,i)=>'100.64.1.'+i)]) {
    const res=await f.post(nonce,{...live,peers:bad})
    assert.equal(res.status,400);assert.equal((await res.json()).error,'badPeer')
  }
  assert.equal((await f.post(nonce,{...live,peer:peers[0]})).status,400)
  assert.equal((await f.post(nonce,{...defaults,enabled:true,peer:ip})).status,400)
  assert.equal(f.saved(),undefined)
  f.bridge.status=()=>({state:'ready',ip,clients:[{peer:peers[0],active:3}]})
  assert.equal((await (await f.get()).json()).status.clients,undefined)
})

test('a legacy client list expands with explicit consent and shrinks without stale peer keys or lost search grants',async()=>{
  const [a,b]=['100.77.1.1','100.77.1.2'], f=fixture(), get=f.ctx.get
  const api={version:1,listSlots:()=>[{account:'chatgpt:A',generation:'A'.repeat(16),ready:true}],searchSlot:async()=>assert.fail()}
  f.ctx.get=k=>k==='chatgptSlotSearch'?api:get(k)
  const original={...defaults,enabled:true,peer:a}
  installSettings(f.ctx,original,()=>f.bridge)
  const {nonce,search,settings}=await (await f.get()).json()
  assert.deepEqual(settings,original)
  const searchSlots=[search.slots[0].binding]
  const both={...defaults,enabled:true,peers:[a,b],searchEnabled:true,searchSlots}
  for(const bad of [{},{confirmPeers:[a]},{confirmPeers:[b]},{confirmPeers:[b],confirmSearch:['unrelated']}]) {
    assert.equal((await f.post(nonce,{...both,...bad})).status,400)
  }
  assert.equal(f.saved(),undefined)
  assert.equal((await f.post(nonce,{...both,confirmPeers:[b],confirmSearch:searchSlots})).status,200)
  assert.deepEqual(f.saved(),{...both,retained:42})
  installSettings(f.ctx,both,()=>f.bridge)
  const next=(await (await f.get()).json()).nonce
  let edited
  f.editor.edit=async(_,change)=>{edited=change({...both,retained:42})}
  assert.equal((await f.post(next,{...both,peers:[b,a]})).status,200)
  assert.deepEqual(edited,{...both,peers:[b,a],retained:42})
  assert.equal((await f.post(next,{...both,peers:[b]})).status,200)
  assert.deepEqual(edited,{...original,peer:b,retained:42,searchEnabled:true,searchSlots})
  f.ctx.get=get // revoked search cannot block removing a device or stopping
  assert.equal((await f.post(next,{...both,peers:[b]})).status,200)
  assert.deepEqual(edited,{...original,peer:b,retained:42})
  assert.equal((await f.post(next,{...both,enabled:false})).status,200)
  assert.deepEqual(edited,{...defaults,peers:[a,b],retained:42})
  assert.equal((await f.post(next,{...both,peers:[]})).status,200)
  assert.deepEqual(edited,{...defaults,enabled:true,retained:42})
})

test('adding eight devices to an unpaired gateway requires matching addresses and no retained consent',async()=>{
  const f=fixture(),peers=Array.from({length:8},(_,i)=>'100.64.1.'+i)
  apply(f.ctx,{})
  const {nonce}=await (await f.get()).json()
  const next={...defaults,enabled:true,peers}
  assert.equal((await f.post(nonce,next)).status,400)
  assert.equal((await f.post(nonce,{...next,confirmPeers:peers})).status,200)
  assert.deepEqual(f.saved(),{...next,retained:42})
})

test('directory suggests public IDs only, without granting access or losing manual IDs', async () => {
  const f = fixture()
  f.ctx.llm.listProviders = () => ['kimi', 'openai-codex', 'chatgpt-session', 'llm-remote', 'kimi', '*', null, 'deepseek']
    .map(id => ({ id, apiKey: 'sensitive', name: 'private' }))
  apply(f.ctx, { allowedProviders: ['manual'] })
  const result = await (await f.get()).json()
  assert.deepEqual(result.availableProviders, ['deepseek', 'kimi'])
  assert.deepEqual(result.settings.allowedProviders, ['manual'])
  assert.doesNotMatch(JSON.stringify(result), /sensitive|private/)
  assert.equal(f.saved(), undefined)
  f.ctx.llm.listProviders = () => { throw Error('private') }
  assert.equal((await (await f.get()).json()).availableProviders, null)
  const allowedProviders = ['manual', 'kimi']
  assert.equal((await f.post(result.nonce, { ...defaults, allowedProviders })).status, 200)
  assert.deepEqual(f.saved().allowedProviders, allowedProviders)
})

test('registration-only start, sign-in link restriction and disposal', async () => {
  const f = fixture()
  const settings = { ...defaults, enabled: true }
  installSettings(f.ctx, settings, actual => { assert.deepEqual(actual, settings); return f.bridge })
  for (const url of ['https://login.tailscale.com/a/test', 'https://login.tailscale.com@bad.example/', 'javascript:bad()']) {
    f.bridge.status = () => ({ state: 'login', url, secret: 'private' })
    const { status } = await (await f.get()).json()
    assert.equal(status.url, url.endsWith('/test') ? url : undefined)
    assert.equal(status.secret, undefined)
  }
  f.close()
  assert.equal(f.closed(), true)
})

test('diagnostics project separate lifetime counters and bounded, content-free event feeds', async () => {
  const f = fixture()
  const time = 1700000000000
  const metadata = { ref: 'a1b2c3d4', time, stage: 'provider', ms: 2500, messageCount: 6, imageCount: 5, requestBytes: 123456 }
  const error = { ...metadata, code: 'RATE_LIMIT', status: 429, recoveredAt: time + 4000, partial: true, retryAfterMs: 2000 }
  const offload = { ...metadata, ref: 'a1b2c3d5', code: 'IMAGE_OFFLOAD_REQUIRED', offloadImages: 4, partial: false }
  const rows = Array.from({ length: 32 }, (_, i) => ({ ...metadata, ref: i.toString(16).padStart(8, '0') }))
  const counters = { completed: 275, failed: 257, recovered: 220, aborted: 13, offloads: 101 }
  f.bridge.status = () => ({ state: 'ready', diagnostics: { ...counters, token: 'private-token',
    errors: [
      { ...metadata, code: 'ABORTED' },
      { ...offload },
      { ...error, message: 'private-provider-message', account: 'private-account', messages: ['private-chat'] },
      ...rows.map(row => ({ ...row, code: 'TIMEOUT' })),
    ],
    offloadEvents: [
      { ...offload, request: 'private-image', recoveredAt: time + 1000 },
      ...rows.map(row => ({ ...row, offloadImages: 1 })),
    ],
  } })
  installSettings(f.ctx, { ...defaults, enabled: true }, () => f.bridge)
  const { status } = await (await f.get()).json()
  const { errors, offloadEvents, ...actualCounters } = status.diagnostics
  assert.deepEqual(actualCounters, counters)
  assert.equal(errors.length, 32)
  assert.equal(offloadEvents.length, 32)
  assert.deepEqual(errors[0], error)
  assert.deepEqual(offloadEvents[0], {...offload,recoveredAt:time+1000})
  assert.equal(errors.at(-1).ref, rows[30].ref)
  assert.equal(offloadEvents.at(-1).ref, rows[30].ref)
  assert.doesNotMatch(JSON.stringify(status), /private-/)
})

test('legacy totals are not presented as failed attempts and event fields reject arbitrary text', async () => {
  const f = fixture()
  const time = 1700000000000
  const event = { ref: 'aabbccdd', time }
  f.bridge.status = () => ({ state: 'ready', diagnostics: { completed: 3, failed: 200,
    errors: [
      { ...event, ref: 'private-reference', code: 'TRANSPORT' },
      { ...event, code: 'ABORTED' },
      { ...event, code: 'IMAGE_OFFLOAD_REQUIRED' },
      { ...event, code: 'private-code', stage: 'private-stage', ms: 'private-duration', status: 'private-status',
        recoveredAt: Infinity, partial: 'private-partial', retryAfterMs: -1 },
    ],
  } })
  installSettings(f.ctx, { ...defaults, enabled: true }, () => f.bridge)
  const { status } = await (await f.get()).json()
  assert.deepEqual(status.diagnostics, { completed: 3,
    errors: [{ ...event, code: 'REMOTE_UNCLASSIFIED' }], offloadEvents: [] })
})

test('only explicit current-tab JSON saves may update known fields', async () => {
  const f = fixture()
  apply(f.ctx, {})
  const { nonce } = await (await f.get()).json()
  const next = { enabled: true, peer: '100.64.0.1', allowedProviders: ['foo', 'foo', 'chatgpt-session'] }
  assert.equal((await f.post('old', next)).status, 409)
  assert.equal((await f.post(nonce, next, 'text/plain')).status, 415)
  for (const peer of ['100.63.255.255', '100.128.0.0', '100.70.0.256', '100.64.0.01', '::1', null]) {
    assert.equal((await f.post(nonce, { ...next, peer })).status, 400)
  }
  for (const allowedProviders of ['foo', ['*'], ['openai-codex'], ['llm-remote'], [null], ['a b']]) {
    assert.equal((await f.post(nonce, { ...next, allowedProviders })).status, 400)
  }
  assert.equal(f.saved(), undefined)
  assert.equal((await f.post(nonce, { ...next, retained: 0 })).status, 200)
  assert.deepEqual(f.saved(), { ...next, retained: 42, allowedProviders: ['foo'] })
  apply(f.ctx, {})
  assert.equal((await f.post(nonce, next)).status, 409)
})

test('editor failures do not expose raw errors or claim success', async () => {
  const f = fixture()
  apply(f.ctx, {})
  const { nonce } = await (await f.get()).json()
  f.editor.edit = async () => { throw Error('sensitive') }
  assert.deepEqual(await (await f.post(nonce, defaults)).json(), { error: 'saveFailed' })
  f.ctx.get = () => undefined
  assert.equal((await f.post(nonce, defaults)).status, 503)
})
