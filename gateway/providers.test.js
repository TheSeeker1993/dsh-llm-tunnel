import assert from 'node:assert/strict'
import test from 'node:test'
import { createProviders } from './providers.js'
import { localAgents } from './local-agents.js'
import { readFile } from 'node:fs/promises'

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
    { id: 'chatgpt:a', provider: chat, label: 'a', models, agentCatalog:null, plan: 'plus', limits: [
      { label: '5h', remaining: 77, resetAt: 2000000000000 }, { label: '7d', remaining: 0, resetAt: 2000000000100 },
    ] },
    { id: 'chatgpt:b', provider: chat, label: 'b', models, agentCatalog:null },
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

test('one slot on two clients gets isolated stable sessions, including identical Persistent chat IDs', async () => {
  const f=fixture(), clients=['100.64.1.1','100.64.1.2'], sessionId='f'.repeat(64)
  const send=(peer,tag,extra={},source=f)=>collect(source.stream('chatgpt:a',{...options,sessionId,system:tag,...extra},peer))
  const id=tag=>f.calls.find(c=>c.system===tag).sessionId
  const persistent={reasoningEffort:'persistent'}
  await Promise.all([send(clients[0],'A'),send(clients[1],'B'),send(clients[0],'A2'),
    send(clients[0],'PA',persistent),send(clients[1],'PB',persistent),send(clients[1],'PB2',persistent)])
  assert.equal(f.writes.length,4)
  assert.equal(new Set(['A','B','PA','PB'].map(id)).size,4)
  assert.equal(id('A'),id('A2'));assert.equal(id('PB'),id('PB2'))
  const reloaded=createProviders(f)
  await send(clients[0],'resumed',persistent,reloaded)
  await send(clients[1],'resumed2',{},reloaded)
  assert.equal(id('resumed'),id('PA'));assert.equal(id('resumed2'),id('B'))
  assert.equal(f.writes.length,4)
  assert.doesNotMatch(JSON.stringify([f.calls,f.writes]),/100\.64\.1\.|f{64}/)
  f.bindings.set(id('A'),'b')
  await assert.rejects(send(clients[0],'conflict'),{code:'REMOTE_ROUTE'})
  await send(clients[1],'still B');assert.equal(id('still B'),id('B'))
})

test('a sessionless task cannot use another client or legacy slot binding', async () => {
  const f=fixture(), first='100.64.1.1', second='100.64.1.2'
  const send=(peer,hasSession)=>collect(f.stream('chatgpt:a',{...options,hasSession,purpose:hasSession?undefined:'translation'},peer))
  await send(undefined,true);await send(first,true)
  assert.notEqual(f.calls[0].sessionId,f.calls[1].sessionId)
  await assert.rejects(send(second,false),{code:'REMOTE_ROUTE'})
  await send(first,false);assert.equal(f.calls[2].sessionId,f.calls[1].sessionId)
  assert.equal(f.writes.length,2)
  await send(second,true);await send(second,false)
  assert.equal(f.calls[3].sessionId,f.calls[4].sessionId)
  assert.equal(f.writes.length,3)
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
  assert.deepEqual(a.agentCatalog,[{id:base,efforts:['low','max','ultra','persistent']}])
  assert.deepEqual(b.agentCatalog,[{id:base,efforts:['low','max']}])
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

test('independent agents see only the standard visible model and levels confirmed for their account',async()=>{
  const sol='gpt-6.2-sol', terra='gpt-6.1-terra'
  const row={id:sol,registration:'known',visibility:'list',contextWindow:500000,reasoningLevels:['medium','private']}
  let error
  const f=fixture([],{report:id=>error?{error}:{models:[row,{...row,id:terra,visibility:'hide'},...(id==='b'?[row]:[])]}})
  f.llm.listModels=async provider=>[sol,sol+'--ctx-272k',terra].map(id=>({provider,id,name:id}))
  f.llm.resolveModelInfo=async (provider,id)=>({provider,id,context:{contextWindow:id.endsWith('272k')?272000:500000},
    reasoning:{efforts:['medium','high'].map(id=>({id,name:id}))}})
  const [a,b]=await f.catalog()
  assert.deepEqual(a.agentCatalog,[{id:sol,efforts:['medium']}]);assert.deepEqual(b.agentCatalog,[])
  assert.equal(a.models.length,3);assert.equal(a.models[1].context.contextWindow,272000)
  error='CATALOG_NETWORK';assert.equal((await f.catalog())[0].agentCatalog,null)
  error='CATALOG_AUTH_REJECTED';assert.deepEqual((await f.catalog())[0].agentCatalog,[])
})

test('gateway and client use the same delegation policy',async()=>{
  for (const file of ['routing.js','profiles.js']) {
    const text=async path=>(await readFile(new URL(path,import.meta.url),'utf8')).replaceAll('\r\n','\n')
    assert.equal(await text(file),await text('../remote/'+file))
  }
})

test('cancellation stops local catalog recovery; auth failures are not retried',async()=>{
  let calls=0
  const c=new AbortController()
  const f=fixture([],{report:id=>{
    calls++
    if (id==='a') c.abort()
    return {error:id==='a'?'CATALOG_NETWORK':'CATALOG_AUTH_REJECTED'}
  }})
  await assert.rejects(f.localProfiles('a',c.signal),{name:'AbortError'})
  await assert.rejects(f.localProfiles('b'),/каталог/)
  assert.equal(calls,2);assert.equal(f.writes.length+f.calls.length,0)
})

test('local workers use the native standard model and exact depth, never create gateway bindings',async()=>{
  const sol='gpt-6.2-sol', small=sol+'--ctx-272k', astra='gpt-6.3-astra'
  const f=fixture([],{report:id=>({models:[sol,astra].map(model=>({id:model,registration:'known',visibility:'list',
    contextWindow:model===sol?500000:272000,reasoningLevels:id==='a'?['low','medium','high']:['low','high']}))})})
  f.llm.listModels=async provider=>[small,sol,astra].map(id=>({provider,id,name:id}))
  f.llm.resolveModelInfo=async (provider,id)=>({provider,id,context:{contextWindow:id===sol?500000:272000},
    reasoning:{efforts:['low','medium','high'].map(id=>({id,name:id})),defaultEffort:'high'}})
  const allowed=[{provider:chat,model:sol},{provider:chat,model:astra}]
  const hooks={},parents=new Map(),settings={allowed}
  const services={agents:parents,systemPrompt:{section:s=>{hooks.prompt=s.text}},subagentModelSelection:{allowedRoutes:()=>settings.allowed}}
  const ctx={get:key=>services[key],effect:f=>f(),on:(k,f)=>hooks[k]=f,llm:{resolveCallConfig:async route=>route}}
  localAgents(ctx,f)
  const route=(model,reasoningEffort)=>({provider:chat,model,reasoningEffort})
  const make=(id,model,account)=>{
    const p={id,session:{id,seq:0,snapshotEvents:()=>[]},model:{current:()=>route(model,'high')}}
    parents.set(id,p);f.bindings.set(id,account);return p
  }
  const a=make('work-a',small,'a'),b=make('work-b',astra,'b')
  const launch=async (parent,tag,kind='spawn')=>{
    let chosen
    const child={id:'worker-'+parent.id,model:{current:parent.model.current,select:v=>{chosen=v}},session:{firstLiveSeq:0,
      header:{origin:'subagent',parentSession:parent.id},ownEvents:()=>[{type:'subagent/descriptor',data:{mode:'continuable',provider:kind}}]}}
    await hooks['tools/execute']({name:kind==='fork'?'subagent_fork':'subagent',agent:parent,arguments:{description:`[${tag}] test`}},()=>hooks['agent/created']({agent:child,source:'startup'}))
    return chosen
  }
  assert.match(hooks.prompt({session:a.session}),/gpt-6.2-sol:medium/)
  assert.deepEqual(await Promise.all([launch(a,sol+':medium'),launch(b,sol+':low')]),[route(sol,'medium'),route(sol,'low')])
  assert.deepEqual(a.model.current(),route(small,'high'))
  assert.match(hooks.prompt({session:a.session}),/500000 tokens: low,medium,high/)
  assert.doesNotMatch(hooks.prompt({session:b.session}),/500000 tokens: low,medium/)
  await assert.rejects(launch(b,sol+':medium'),/отменён/)
  await assert.rejects(launch(a,small+':medium'),/отменён/)
  assert.equal(await launch(a,sol+':medium','fork'),undefined)
  settings.allowed=[route(small,'medium')];await assert.rejects(launch(a,sol+':medium'),/отменён/)
  settings.allowed=undefined;await assert.rejects(launch(a,sol+':medium'),/отменён/)
  settings.allowed=allowed;f.bindings.set('worker-work-a','b');await assert.rejects(launch(a,sol+':medium'),/отменён/)
  f.bindings.delete('worker-work-a');ctx.llm.resolveCallConfig=async r=>{f.bindings.set(a.id,'b');return r}
  await assert.rejects(launch(a,sol+':medium'),/отменён/)
  assert.equal(f.writes.length+f.calls.length,0)
})

function resetFixture() {
  const log = [], csrfToken='d'.repeat(64), secret='private-credit', state={outcome:'reset'}
  const f = fixture([], {async resets(req){
    if(req.method === 'GET') {
      const accountId = new URL(req.url).searchParams.get('accountId')
      if (state.hold) { state.hold.started.resolve();await state.hold.resume.promise }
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

test('reset confirmation is bound to the issuing channel while slot locking spans clients',async()=>{
  const f=resetFixture(), account='chatgpt:a'
  const a='first-channel',b='other-channel',reconnected='new-channel'
  const offer=async channel=>(await f.resets(account,undefined,channel)).credits[0]
  const send=(channel,action,ticket)=>f.reset(account,{action,token:ticket.confirmation,channel:a},undefined,channel)
  const [left,right]=await Promise.all([offer(a),offer(b)])
  await assert.rejects(send(b,'begin',left));await assert.rejects(send(undefined,'begin',left))
  const [p,q]=await Promise.allSettled([send(a,'begin',left),send(b,'begin',right)])
  assert.equal(p.status,'fulfilled');assert.equal(q.status,'rejected')
  const first=p.value
  await assert.rejects(send(b,'begin',right));await assert.rejects(send(b,'cancel',first))
  await assert.rejects(send(reconnected,'advance',first))
  const last=await send(a,'advance',first)
  await assert.rejects(send(b,'consume',last));await assert.rejects(send(reconnected,'consume',last))
  assert.deepEqual(f.log,['begin','advance'])
  f.state.outcome='unknown'
  assert.equal((await send(a,'consume',last)).outcome,'unknown')
  await assert.rejects(send(a,'consume',last));await assert.rejects(send(b,'begin',right))
  assert.deepEqual(f.log,['begin','advance','consume'])
  assert.doesNotMatch(JSON.stringify([left,right,first,last]),/channel|private/)
  const renewed=await send(b,'begin',await offer(b))
  assert.equal((await send(b,'cancel',renewed)).aborted,true)
})

test('a late credit listing from another client cannot reissue a consumed offer', async()=>{
  const f=resetFixture(), account='chatgpt:a'
  const change=(action,offer)=>f.reset(account,{action,token:offer.confirmation},undefined,'left')
  const [offer]=(await f.resets(account,undefined,'left')).credits
  const last=await change('advance',await change('begin',offer))
  const hold=f.state.hold={started:Promise.withResolvers(),resume:Promise.withResolvers()}
  const delayed=assert.rejects(f.resets(account,undefined,'right'),{code:'REMOTE_ROUTE'})
  await hold.started.promise
  try {assert.equal((await change('consume',last)).outcome,'reset')}
  finally {hold.resume.resolve()}
  await delayed
  assert.deepEqual(f.log,['begin','advance','consume'])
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

test('sessionless auxiliary reads require a pre-existing exact binding and never select a slot', async () => {
  const f = fixture()
  const ask = (slot, purpose, hasSession) => collect(f.stream('chatgpt:'+slot, {...options, purpose, hasSession, maxTokens:480}))
  await assert.rejects(ask('a',undefined,false), {code:'REMOTE_ROUTE'})
  await assert.rejects(ask('a','translation'), {code:'REMOTE_ROUTE'})
  await assert.rejects(ask('a','timeline-report','yes'), {code:'REMOTE_ROUTE'})
  assert.equal(f.writes.length + f.calls.length, 0)
  await ask('a','session-title',true)
  await ask('a','timeline-report',true)
  await ask('a','translation')
  await assert.rejects(ask('b','translation'), {code:'REMOTE_ROUTE'})
  assert.equal(f.writes.length, 1)
  assert.deepEqual(f.calls.map(c=>c.purpose), ['session-title','timeline-report','translation'])
  assert.ok(f.calls.every(c=>c.sessionId===f.writes[0] && c.maxTokens===480 && !('hasSession' in c)))
  f.bindings.set(f.writes[0],'b')
  await assert.rejects(ask('a','translation'), {code:'REMOTE_ROUTE'})
  assert.equal(f.calls.length,3)
})

test('catalog readers cancel independently and abandon a hung generation of the catalog', async () => {
  const f = fixture(), gate = Promise.withResolvers(), started = Promise.withResolvers()
  let calls = 0
  f.llm.resolveModelInfo = async (provider,id,signal) => {
    calls++
    if (calls===1) { started.resolve(signal); await gate.promise }
    return {provider,id,context:{contextWindow:872000},defaultMaxTokens:4096,systemPromptUpdate:'in-history',extra:'private'}
  }
  const a = new AbortController(), b = new AbortController()
  const one = f.catalog(a.signal), two = f.catalog(b.signal)
  const signal = await started.promise
  a.abort(); await assert.rejects(one, {name:'AbortError'})
  assert.equal(signal.aborted,false)
  b.abort(); await assert.rejects(two, {name:'AbortError'})
  assert.equal(signal.aborted,true)
  const [next] = await f.catalog()
  assert.equal(calls,2)
  assert.deepEqual(next.models,[{id:'m',name:'Model',context:{contextWindow:872000},defaultMaxTokens:4096,systemPromptUpdate:'in-history'}])
  gate.resolve()
})

test('failed or mismatched exact discovery cannot advertise stale capabilities',async()=>{
  const f=fixture()
  f.llm.listModels=async provider=>['good','failed','other'].map(id=>({provider,id,name:id}))
  f.llm.resolveModelInfo=async (provider,id)=>{
    if (id==='failed') throw Error('private')
    return {provider,id:id==='other'?'unexpected':id,defaultMaxTokens:-1,maxTokens:128000,systemPromptUpdate:'unknown'}
  }
  assert.deepEqual((await f.catalog())[0].models,[{id:'good',name:'good'}])
})
