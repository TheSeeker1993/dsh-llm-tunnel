import assert from 'node:assert/strict'
import test from 'node:test'
import { createProviders } from './providers.js'

const chat = 'chatgpt-session'
const options = { model: 'm', messages: [] }
const collect = stream => Array.fromAsync(stream)

function fixture(allowed) {
  const slots = ['a', 'b', 'off'].map(id => ({ id, label: id, configured: id !== 'off', extra: 'private' }))
  const bindings = new Map(), writes = [], calls = [], queries = []
  const connection = {
    browserPeer: {},
    createSharedFetchHandler(channel) {
      assert.equal(channel, '/api')
      return { async fetch(req, peer) {
        assert.equal(peer, connection.browserPeer)
        const { pathname, searchParams } = new URL(req.url)
        if (pathname === '/api/chatgpt-quota') {
          assert.equal(req.method, 'GET')
          if (searchParams.get('accountId') !== 'a') return new Response('private', { status: 500 })
          return Response.json({ status: 'logged-in', planType: 'plus', extra: 'private', windows: [
            { id: 'primary', windowDurationMins: 300, resetsAt: 2000000000000, usedPercent: 23 },
            { id: 'secondary', windowDurationMins: 10080, resetsAt: 2000000000100, usedPercent: 101 },
            { id: 'invalid', resetsAt: null, usedPercent: 30 },
          ] })
        }
        assert.equal(pathname, '/api/chatgpt-accounts')
        let session = searchParams.get('sessionId')
        if (req.method === 'POST') {
          const body = await req.json()
          assert.equal(body.action, 'select')
          session = body.sessionId
          assert.match(session, /^tsnet_gateway_[a-f0-9]{64}$/)
          writes.push(session)
          bindings.set(session, body.accountId)
        }
        return Response.json({ accounts: slots, sessionAccountId: bindings.get(session) ?? null })
      } }
    },
  }
  const llm = {
    listProviders: () => [chat, 'openai-codex', 'deepseek-account', 'llm-remote', 'other'].map(id => ({ id, name: id })),
    async listModels(provider) { queries.push(provider); return [{ provider, id: 'm', name: 'Model', extra: 'private' }] },
    async resolveModelInfo(provider, id) {
      return { provider, id, context: { contextWindow: 123, extra: 'private' },
        reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High', extra: 'private' }] } }
    },
    async isModelInCatalog(provider, model) { return (await this.listModels(provider)).some(m => m.id === model) },
    async prepareCall(config, signal) {
      return { config: { ...config, reasoningEffort: config.reasoningEffort ?? 'high' }, async *stream(request) {
        assert.equal(request.signal, signal)
        calls.push(request)
        yield { type: 'text-delta', index: 0, text: bindings.get(request.sessionId) ?? request.provider }
        yield { type: 'finish', reason: { kind: 'stop' } }
      } }
    },
  }
  return { ...createProviders({ connection, llm }, allowed), connection, llm, slots, bindings, writes, calls, queries }
}

test('catalog projects public metadata only, never selects, tolerates missing quota', async () => {
  const f = fixture()
  const models = [{ id: 'm', name: 'Model', context: { contextWindow: 123 },
    reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } }]
  assert.deepEqual(await f.catalog(), [
    { id: 'chatgpt:a', provider: chat, label: 'a', models, plan: 'plus', limits: [
      { label: '5h', remaining: 77, resetAt: 2000000000000 }, { label: '7d', remaining: 0, resetAt: 2000000000100 },
    ] },
    { id: 'chatgpt:b', provider: chat, label: 'b', models },
  ])
  assert.deepEqual(f.queries, [chat])
  assert.equal(f.writes.length, 0)
})

test('concurrent calls isolate slots, ignore injected routes and preserve replay and cancellation', async () => {
  const f = fixture()
  const replayState = { response: 'opaque' }
  const request = { ...options, provider: 'other', sessionId: 'original', signal: new AbortController().signal,
    messages: [{ role: 'assistant', source: { kind: 'model', provider: 'remote', replayState } }] }
  const result = await Promise.all(['a', 'b', 'a'].map(id => collect(f.stream(`chatgpt:${id}`, request))))
  assert.deepEqual(result.map(chunks => chunks[0].text), ['a', 'b', 'a'])
  assert.equal(f.bindings.size, 2)
  assert.equal(f.writes.length, 2)
  for (const call of f.calls) {
    assert.equal(call.provider, chat)
    assert.equal(call.reasoningEffort, 'high')
    assert.equal(call.signal, request.signal)
    assert.equal(call.messages[0].source.provider, chat)
    assert.equal(call.messages[0].source.replayState, replayState)
  }
  assert.equal(request.messages[0].source.provider, 'remote')
  assert.equal(f.bindings.has('original'), false)
})

test('rechecks slot and route on every call; never falls back or overwrites a conflicting binding', async () => {
  const f = fixture()
  await collect(f.stream('chatgpt:a', options))
  f.bindings.set(f.writes[0], 'b')
  await assert.rejects(collect(f.stream('chatgpt:a', options)))
  f.slots[1].configured = false
  for (const id of ['chatgpt:b', 'chatgpt:off', 'chatgpt:missing', 'chatgpt:a&b', 'provider:chatgpt-session', 'provider:other']) {
    await assert.rejects(collect(f.stream(id, options)))
  }
  await assert.rejects(collect(f.stream('chatgpt:a', { ...options, model: 'unknown' })))
  f.llm.listProviders = () => []
  await assert.rejects(collect(f.stream('chatgpt:a', options)))
  assert.equal(f.calls.length, 1)
  assert.equal(f.writes.length, 1)
})

test('only explicit routes, never ambient Codex; independent of ChatGPT availability', async () => {
  const allowed = ['deepseek-account', 'openai-codex', 'llm-remote']
  const f = fixture(allowed)
  allowed.push('other')
  f.llm.listModels = async provider => {
    if (provider === chat) throw Error('private')
    return [{ provider, id: 'm', name: 'Model' }]
  }
  assert.deepEqual((await f.catalog()).map(a => a.id), ['provider:deepseek-account'])
  for (const id of ['provider:openai-codex', 'provider:other', 'provider:llm-remote']) await assert.rejects(collect(f.stream(id, options)))
  await assert.rejects(collect(f.stream('provider:deepseek-account', { ...options, model: 'unknown' })))
  await collect(f.stream('provider:deepseek-account', { ...options, sessionId: 'original' }))
  assert.equal(f.calls[0].provider, 'deepseek-account')
  assert.equal(f.calls[0].sessionId, undefined)
  assert.equal(f.writes.length, 0)
})

test('cancellation before dispatch does not stream', async () => {
  const f = fixture()
  await assert.rejects(collect(f.stream('chatgpt:a', { ...options, signal: AbortSignal.abort() })), { name: 'AbortError' })
  assert.deepEqual(f.queries, [])
  assert.equal(f.writes.length + f.calls.length, 0)
})
