import assert from 'node:assert/strict'
import test from 'node:test'
import { createProviders } from './providers.js'

const chat = 'chatgpt-session'
const options = { model: 'm', messages: [] }
const collect = stream => Array.fromAsync(stream)

function fixture(allowed, {report, resets} = {}) {
  const slots = ['a', 'b', 'off'].map(id => ({ id, label: id, configured: id !== 'off', extra: 'private' }))
  const bindings = new Map(), writes = [], calls = [], queries = []
  const connection = {
    browserPeer: {},
    createSharedFetchHandler(channel) {
      assert.equal(channel, '/api')
      return { async fetch(req, peer) {
        assert.equal(peer, connection.browserPeer)
        const { pathname, searchParams } = new URL(req.url)
        if (pathname === '/api/chatgpt-catalog-report') {
          assert.equal(req.method, 'GET')
          return Response.json(report?.(searchParams.get('accountId')) ?? {error:'unavailable'})
        }
        if (pathname === '/api/chatgpt-resets') return resets(req)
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

test('per-account reports filter advanced efforts and contexts, and preserve image capability', async () => {
  const base = 'gpt-6.3-astra', large = `${base}--ctx-872k`, small = `${base}--ctx-500k`
  const f = fixture([], {report: id => ({models: [{ id:base, visibility:'list', registration:'known',
    contextWindow:272000, maxContextWindow:id==='a' ? 872000:500000,
    reasoningLevels:id==='a' ? ['low','max','ultra','persistent'] : ['low','max'] }]})})
  f.llm.listModels = async provider => [base, small, large].map(id=>({provider,id,name:id}))
  f.llm.resolveModelInfo = async (provider,id) => ({provider,id,inputModalities:['text','image','bad'],
    context:{contextWindow:id===base ? 272000 : id===large ? 872000 : 500000},
    reasoning:{efforts:['low','max','ultra','persistent'].map(id=>({id,name:id})),defaultEffort:'low'}})
  const [a,b]=await f.catalog()
  assert.deepEqual(a.models.map(m=>m.id),[base,small,large]);assert.deepEqual(b.models.map(m=>m.id),[base,small])
  assert.deepEqual(a.models[2].inputModalities,['text','image'])
  assert.deepEqual(a.models[2].reasoning.efforts.map(e=>e.id),['low','max','ultra','persistent'])
  assert.deepEqual(b.models[1].reasoning.efforts.map(e=>e.id),['low','max'])
  assert.equal(a.models[2].context.contextWindow,872000)
  const call = (sessionId,reasoningEffort='persistent')=>collect(f.stream('chatgpt:a',{...options,model:large,reasoningEffort,sessionId}))
  for (const id of ['a','b','a']) await call(id.repeat(64))
  assert.notEqual(f.calls[0].sessionId,f.calls[1].sessionId)
  assert.equal(f.calls[0].sessionId,f.calls[2].sessionId)
  assert.equal(f.calls[0].reasoningEffort,'persistent');assert.equal(f.calls[0].model,large)
  await assert.rejects(call('not-a-hash'))
  await call('unused','ultra');assert.equal(f.calls[3].reasoningEffort,'ultra')
  f.llm.prepareCall = async config=>({config:{...config,reasoningEffort:'low'}})
  await assert.rejects(call('a'.repeat(64)))
})

function resetFixture() {
  const log = [], csrfToken='d'.repeat(64), secret='private-credit', state={outcome:'reset'}
  const f = fixture([], {async resets(req){
    if(req.method === 'GET') {
      const accountId = new URL(req.url).searchParams.get('accountId')
      return Response.json({accountId,csrfToken,freshness:'fresh',fetchedAt:Date.now(),availableCount:1,
        credits:['redeemed','available','redeeming'].map(status=>({id:secret+status,status,expiresAt:null,resetType:'codex_rate_limits'}))})
    }
    const body=await req.json(), {accountId,action}=body
    log.push(action)
    assert.equal(req.headers.get('x-chatgpt-reset-csrf'),csrfToken)
    const creditId=secret+'available'
    if(action==='begin') assert.equal(body.creditId,creditId)
    if(action==='advance') assert.equal(body.nonce,'private-nonce1')
    if(action==='cancel') return Response.json({accountId,aborted:true})
    if(action==='consume') {
      assert.equal(body.nonce,'private-nonce2')
      return Response.json({accountId,creditId,outcome:state.outcome,secret})
    }
    const stage=action==='begin'?1:2
    return Response.json({accountId,stage,credit:{id:creditId},nonce:'private-nonce'+stage,expiresAt:Date.now()+60000})
  }})
  const submit=(action,item,accountId='chatgpt:a',signal)=>f.reset(accountId,{action,token:item.confirmation},signal)
  const list=()=>f.resets('chatgpt:a')
  return {...f,log,submit,list,state,csrfToken}
}

test('reset needs three explicit account-bound transitions, hides credentials, consumes once', async () => {
  const {list,submit,log,csrfToken}=resetFixture()
  const view=await list(), [credit]=view.credits
  assert.equal(view.credits.length,1); assert.equal(view.availableCount,1)
  assert.match(credit.confirmation,/^[a-f0-9]{64}$/)
  await assert.rejects(submit('consume',credit));await assert.rejects(submit('begin',credit,'chatgpt:b'))
  assert.deepEqual(log,[])
  const first=await submit('begin',credit)
  assert.equal(first.stage,1);assert.notEqual(first.confirmation,credit.confirmation)
  await assert.rejects(submit('begin',credit)); await assert.rejects(submit('consume',first))
  const another=(await list()).credits[0]
  await assert.rejects(submit('begin',another))
  const second=await submit('advance',first)
  assert.equal(second.stage,2);assert.notEqual(second.confirmation,first.confirmation)
  assert.doesNotMatch(JSON.stringify({view,first,second}),new RegExp(`private|nonce|csrf|${csrfToken}`))
  const results=await Promise.allSettled([submit('consume',second),submit('consume',second)])
  assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected'])
  assert.deepEqual(results[0].value,{accountId:'chatgpt:a',outcome:'reset'})
  await assert.rejects(submit('consume',second))
  assert.deepEqual(log,['begin','advance','consume'])
})

test('reset rejects expired, canceled, disconnected, wrong provider and signed out tickets', async t => {
  t.mock.timers.enable({apis:['Date'],now:1700000000000})
  const {submit,list,resets,slots,log}=resetFixture()
  for(const id of ['chatgpt:off','provider:other','chatgpt:a&b','chatgpt:x']) await assert.rejects(resets(id))
  const begin=async()=>submit('begin',(await list()).credits[0])
  const first=await begin()
  assert.deepEqual(await submit('cancel',first),{accountId:'chatgpt:a',aborted:true})
  await assert.rejects(submit('advance',first))
  const next=await begin()
  t.mock.timers.tick(60001);await assert.rejects(submit('advance',next))
  const final=await submit('advance',await begin())
  await assert.rejects(submit('consume',final,'chatgpt:a',AbortSignal.abort()))
  await assert.rejects(submit('consume',final))
  const changed=await begin()
  slots[0].configured=false;await assert.rejects(submit('advance',changed))
  assert.deepEqual(log,['begin','cancel','begin','begin','advance','begin'])
})

test('unknown outcome cannot leak a payload or trigger a retry',async()=>{
  const {list,submit,log,state}=resetFixture()
  const second=await submit('advance',await submit('begin',(await list()).credits[0]))
  state.outcome='private-info'
  assert.deepEqual(await submit('consume',second),{accountId:'chatgpt:a',outcome:'unknown'})
  await assert.rejects(submit('consume',second))
  assert.deepEqual(log,['begin','advance','consume'])
})

test('media preflight checks exact configured slot and actual modality without changing bindings', async () => {
  const f = fixture(['deepseek-account'])
  await assert.rejects(f.validateMedia('chatgpt:a', 'm'))
  f.llm.resolveModelInfo = async (provider, id) => ({ provider, id, inputModalities: ['text', 'image'] })
  await f.validateMedia('chatgpt:a', 'm')
  await f.validateMedia('provider:deepseek-account', 'm')
  for (const id of ['chatgpt:off', 'chatgpt:missing', 'provider:other', 'provider:chatgpt-session']) {
    await assert.rejects(f.validateMedia(id, 'm'))
  }
  await assert.rejects(f.validateMedia('chatgpt:a', 'wrong'))
  await assert.rejects(f.validateMedia('chatgpt:a', 'm', AbortSignal.abort()), {name:'AbortError'})
  const args = { ...options, messages: [{ role:'user', content:[{type:'image'}] }] }
  await assert.rejects(collect(f.stream('chatgpt:a', args)))
  assert.equal(f.writes.length + f.calls.length, 0)
  const prepare = f.llm.prepareCall
  f.llm.prepareCall = async config => ({...await prepare(config), inputModalities:['image']})
  await collect(f.stream('chatgpt:a', args))
  assert.equal(f.calls.length, 1)
})
