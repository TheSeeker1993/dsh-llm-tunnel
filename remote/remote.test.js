import assert from 'node:assert/strict'
import test from 'node:test'
import { validPeer, catalogFor, createRemote, provider } from './adapter.js'
import { mount, settingsRoute, routeAttachments } from './index.js'

const peer = '100.64.1.2'
const account = { id: 'alice', provider: 'upstream', label: 'Alice', plan: 'Plus', limits: [{ label: '5h', remaining: 0, resetAt: 12345 }],
  models: [{ id: 'model-1', name: 'Model', context: { contextWindow: 8192 }, reasoning: { efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'low' } }] }
const second = { ...account, id: 'bob', label: 'Bob' }
const finish = { type: 'finish', reason: { kind: 'stop' } }
const collect = async stream => Array.fromAsync(stream)

test('only Tailscale v4 or initial enrollment', () => {
  for (const value of ['', peer, '100.127.255.255']) assert.ok(validPeer(value))
  for (const value of ['100.63.0.1', '100.128.0.1', '127.0.0.1', '100.64.0.1:80', 'https://x', null, [], '100.064.1.2']) assert.equal(validPeer(value), false)
})

test('catalog binds peer + provider + account + model, never just display name', () => {
  const key = (ip, a) => catalogFor(ip, [a]).rows[0].models[0].id
  assert.equal(key(peer, account), key(peer, { ...account, label: 'changed' }))
  assert.notEqual(key(peer, account), key('100.100.1.2', account))
  assert.notEqual(key(peer, account), key(peer, second))
  assert.notEqual(key(peer, account), key(peer, { ...account, provider: 'other' }))
  assert.throws(() => catalogFor(peer, [account, account]), /Duplicate/)
  assert.throws(() => catalogFor(peer, [{ ...account, models: [...account.models, ...account.models] }]), /Duplicate/)
})

function fixture() {
  const calls = []
  const bridge = { state: 'connected', status() { return { state: this.state } },
    catalog: async () => [account, second], close() { this.closed = true },
    async *stream(id, options) { calls.push({ id, options }); yield finish } }
  const remote = createRemote(class {}, bridge, peer, () => {},undefined,undefined,{attempts:0})
  return { calls, bridge, remote, adapter: remote.adapter }
}

test('context variants preserve the original gateway route and the 1.0 session id', async () => {
  const { adapter, bridge, remote, calls } = fixture()
  const [base] = await adapter.listModels()
  const variant = { ...account.models[0], id: 'model-1--ctx-872k', context: {contextWindow:872000} }
  bridge.catalog = async () => [{...account,models:[...account.models,variant]}]
  const [original, extended] = (await remote.read(undefined,true)).rows[0].models
  assert.equal(original.id,base.id)
  assert.notEqual(extended.id,base.id)
  assert.equal(extended.originalId,variant.id)
  assert.equal((await adapter.resolveModel(provider,extended.id)).context.contextWindow,872000)
  await collect(adapter.stream({provider, model:extended.id, messages:[]}))
  assert.equal(calls[0].options.model,variant.id)
})

test('session routing preserves controls, tool history and signal, isolates replay', async () => {
  const { calls, adapter } = fixture()
  const [a, b] = await adapter.listModels()
  const info = await adapter.resolveModel(provider, b.id)
  assert.deepEqual(info.context, account.models[0].context)
  assert.deepEqual(info.reasoning, account.models[0].reasoning)
  assert.deepEqual(info.inputModalities, ['text'])
  const messages = [a, b].map(m => Object.freeze({ role: 'assistant', content: [], source: { kind: 'model', provider, model: m.id, replayState: { response: m.id } } }))
  const options = Object.freeze({ provider, model: b.id, messages, signal: new AbortController().signal, toolHistory: { updates: [], tools: [] }, reasoningEffort: 'low', system: 'system' })
  assert.deepEqual(await collect(adapter.stream(options)), [finish])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].id, 'bob')
  const sent = calls[0].options
  assert.equal(sent.model, 'model-1'); assert.equal(sent.provider, 'upstream')
  for (const field of ['signal', 'toolHistory', 'reasoningEffort', 'system']) assert.equal(sent[field], options[field])
  assert.equal(sent.messages[0].source.replayState, undefined)
  assert.equal(sent.messages[1].source.replayState.response, b.id)
  assert.equal(messages[0].source.replayState.response, a.id)
})

test('no dispatch on stale selection, unsupported attachment, cancellation or disconnect', async () => {
  const { calls, bridge, adapter, remote } = fixture()
  const [model] = await adapter.listModels()
  const invoke = extra => collect(adapter.stream({ provider, model: model.id, messages: [], ...extra }))
  for (const type of ['image', 'file']) await assert.rejects(invoke({ messages: [{ role: 'tool', content: [{ type }] }] }), /attachments/)
  await assert.rejects(invoke({ signal: AbortSignal.abort() }), { name: 'AbortError' })
  await assert.rejects(invoke({ model: 'unknown' }), /unavailable/)
  bridge.catalog = async () => [second]
  await remote.read(undefined, true)
  await assert.rejects(invoke(), {code:'REMOTE_ROUTE'})
  bridge.state = 'disconnected'
  assert.deepEqual(await adapter.listModels(), [])
  await assert.rejects(invoke(), {code:'REMOTE_OFFLINE'})
  remote.close(); assert.ok(bridge.closed); assert.deepEqual(calls, [])
})

test('local and remote Kimi with identical model names never replace each other', async () => {
  const { bridge, calls } = fixture()
  const upstream = 'kimi-coding'
  bridge.catalog = async () => [{ ...account, id: 'provider:kimi-coding', provider: upstream }]
  let hook, adapter
  const ctx = {
    fiber: {}, connection: { fetch: { register() {} } },
    loader: { import: async () => ({ LlmAdapter: class {} }) },
    llm: { registerAdapter(_, instance) { adapter = instance } },
    effect(fn) { fn() }, on(_, fn) { hook = fn }, emit() {},
  }
  await mount(ctx, { enabled: true, peer }, () => bridge)
  const [route] = await adapter.listModels()
  let localCount = 0
  const invoke = (provider, model) => {
    const request = { provider, model, messages: [] }
    return collect(hook(request, async function* () {
      if (provider === upstream) { localCount++; yield finish }
      else yield* adapter.stream(request)
    }))
  }
  await invoke(provider, route.id)
  assert.equal(calls[0].id, 'provider:kimi-coding')
  assert.equal(calls[0].options.model, 'model-1')
  bridge.state = 'login'
  await assert.rejects(invoke(provider, route.id), {code:'REMOTE_LOGIN'})
  assert.equal(localCount, 0)
  await invoke(upstream, 'model-1')
  assert.equal(localCount, 1); assert.equal(calls.length, 1)
})

test('local routes stay available even during enrollment; only remote attachments are blocked', async () => {
  for (const config of [{}, { enabled: true }, { enabled: true, peer }]) {
    let guard, registered, started, cleanup
    const ctx = { fiber: {}, connection: { fetch: { register() {} } }, loader: { import: async () => ({ LlmAdapter: class {} }) },
      llm: { registerAdapter(routes) { registered = routes } }, effect(fn) { cleanup = fn() }, emit(){},
      on(event, handler) { assert.equal(event, 'llm/stream'); guard = handler } }
    await mount(ctx, config, options => { started = options; return fixture().bridge })
    if (config.enabled) {
      assert.deepEqual(started.loadPolicy(),{max:6,heavy:2,adaptive:true,retries:10})
      assert.equal(started.mode,'remote');assert.equal(started.peer,config.peer??'')
      assert.deepEqual(registered, config.peer ? [provider] : undefined)
      let count = 0
      async function* next() { count++; yield finish }
      for (const local of ['deepseek-account','kimi-coding','chatgpt-session']) {
        assert.deepEqual(await collect(guard({ provider: local, messages: [{content:[{type:'image'}]}] }, next)), [finish])
      }
      assert.equal(count, 3); count = 0
      for (const type of ['file', 'image']) {
        const blocked = await collect(guard({ provider, messages: [{ role: 'user', content: [{ type }] }] }, next))
        assert.equal(blocked[0].reason.failure.code, config.peer?'REMOTE_ROUTE':'TRANSPORT'); assert.equal(count, 0)
      }
      assert.deepEqual(await collect(guard({ provider, messages: [] }, next)), [finish]); assert.equal(count, 1)
    } else assert.deepEqual([guard, started, registered], [undefined, undefined, undefined])
    cleanup()
  }
})

test('image calls preserve upstream failures; local I/O and transport are not conflated',async()=>{
  const options={provider,messages:[{content:[{type:'image'}]}]}
  const [lost]=await collect(routeAttachments(options,null,{async *stream(){throw Object.assign(Error('SECRET'),{code:'REMOTE_UNCERTAIN'})}}))
  assert.equal(lost.reason.failure.code,'REMOTE_UNCERTAIN');assert.doesNotMatch(lost.reason.failure.message,/SECRET/)
  const upstream={type:'finish',reason:{kind:'error',failure:{code:'CONTEXT_WINDOW_EXCEEDED',message:'context'}}}
  assert.deepEqual(await collect(routeAttachments(options,null,{async *stream(){yield upstream}})),[upstream])
  for (const [message,code] of [['Remote LLM disconnected','TRANSPORT'],['Шлюз занят. Повторите позже.','RATE_LIMIT'],
    ['Превышено время ожидания ответа шлюза.','TIMEOUT'],['Сообщение превышает допустимый размер канала.','TUNNEL_SIZE'],['SECRET','REMOTE_ATTACHMENT']]) {
    const [chunk]=await collect(routeAttachments(options,null,{async *stream(){throw Object.assign(Error(message),{code:'REMOTE_ATTACHMENT'})}}))
    assert.equal(chunk.reason.failure.code,code);assert.doesNotMatch(chunk.reason.failure.message,/SECRET/)
  }
})

test('owner settings: nonce, peer validation, bounded projection, trusted login and persistence', async () => {
  const { bridge, remote } = fixture()
  let saved
  const ctx = { fiber: { entry: {} }, get: () => ({ edit: async (_, change) => { saved = change({ keep: true }) } }) }
  const route = settingsRoute(ctx, { enabled: true, peer }, bridge, remote)
  const url = 'http://localhost/api/dsh-llm-remote?accounts'
  const get = async () => (await route.fetch(new Request(url))).json()
  const { nonce, accounts } = await get()
  assert.deepEqual(accounts[0].limits, account.limits)
  assert.equal(accounts[0].models[0].originalId, 'model-1')
  assert.match(accounts[0].models[0].id, /^remote-[a-f0-9]{64}$/)
  const post = (ip, token = nonce) => route.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-llm-remote': token }, body: JSON.stringify({ enabled: true, peer: ip }) }))
  assert.equal((await post(peer, 'wrong')).status, 403)
  assert.equal((await post('127.0.0.1')).status, 400)
  assert.equal(saved, undefined)
  assert.equal((await post(peer)).status, 200); assert.deepEqual(saved, { enabled: true, peer, keep: true })
  bridge.status = () => ({ state: 'login', url: 'https://login.tailscale.com.example.com/a' })
  assert.equal((await get()).url, undefined)
  bridge.status = () => ({ state: 'login', url: 'https://login.tailscale.com/a' })
  assert.equal((await get()).url, 'https://login.tailscale.com/a')
})

test('unloading during bridge startup closes the orphan before adapter registration', async () => {
  const controller = new AbortController()
  let closed=0
  const ctx={fiber:{signal:controller.signal},loader:{import:async()=>({LlmAdapter:class {}})}}
  await mount(ctx,{enabled:true,peer},async()=>{controller.abort();return {close(){closed++}}})
  assert.equal(closed,1)
})

test('concurrent peer edits cannot race a live activation', async () => {
  const {bridge,remote}=fixture()
  const wait=Promise.withResolvers(), entered=Promise.withResolvers()
  let calls=0
  const route=settingsRoute({fiber:{entry:{}},get:()=>({edit(){calls++;entered.resolve();return wait.promise}})}, {},bridge,remote)
  const url='http://localhost/api/dsh-llm-remote'
  const {nonce}=await (await route.fetch(new Request(url))).json()
  const post=ip=>route.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json','x-llm-remote':nonce},body:JSON.stringify({enabled:true,peer:ip})}))
  const first=post(peer);await entered.promise
  assert.equal((await post('100.64.1.3')).status,409);assert.equal(calls,1)
  wait.resolve();assert.equal((await first).status,200)
})

test('closed picker can read live status without triggering quota refresh', async () => {
  const { bridge, remote } = fixture()
  let requests = 0
  bridge.catalog = async () => { requests++; return [account] }
  const route = settingsRoute({ fiber: {} }, { enabled: true, peer }, bridge, remote)
  const get = async (query = '') => (await route.fetch(new Request('http://localhost/api/dsh-llm-remote' + query))).json()
  assert.equal((await get()).state, 'connected'); assert.equal(requests, 0)
  assert.equal((await get('?accounts')).accounts.length, 1); assert.equal(requests, 1)
  assert.equal((await get()).accounts, undefined)
  bridge.state = 'disconnected'
  assert.equal((await get()).state, 'disconnected')
  assert.equal((await get('?accounts&refresh')).accounts, undefined); assert.equal(requests, 1)
})
