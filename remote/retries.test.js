import assert from 'node:assert/strict'
import test from 'node:test'
import { installRetries } from './retries.js'

const base = Object.freeze({mode:'normal', maxRetries:5, initialDelayMs:500, maxDelayMs:10000, jitterRatio:0.1,
  retryableCodes:Object.freeze(['EMPTY_RESPONSE','INVALID_TOOL_ARGUMENTS','RATE_LIMIT','SERVER','TIMEOUT','TRANSPORT'])})
const event = (code, extra={}) => ({provider:'llm-remote', agent:{}, turn:1, step:1, retryPolicy:base,
  failure:Object.freeze({code,message:'failure',...extra}), signal:new AbortController().signal})

function fixture(retries,modern=false) {
  let hook
  const config={retries}
  installRetries({on(name,callback,options){
    assert.equal(hook,undefined);assert.equal(name,modern?'agent/request-finish':'agent/request-error');assert.equal(options.prepend,true);hook=callback
  }},()=>config,modern)
  const inspect=payload=>hook(payload,()=>({policy:payload.retryPolicy,failure:modern?payload.reason?.failure:payload.failure}))
  return {config,hook,inspect}
}

const finish=(kind,code,extra={})=>{
  const {provider,failure,...rest}=event(code,extra)
  return {...rest,config:{provider},reason:Object.freeze({kind,failure})}
}

test('0.4 successful finishes and other providers pass through exactly once without reading retry settings',async()=>{
  let hook, calls=0
  installRetries({on(_,callback){hook=callback}},()=>assert.fail('no retry decision'),true)
  for(const kind of ['stop','tool-calls','max-tokens','other']) {
    const e=Object.freeze({...finish(kind,'TIMEOUT'),reason:{kind}})
    assert.equal(await hook(e,()=>{calls++}),undefined)
  }
  const foreign={...finish('error','SERVER'),provider:'llm-remote',config:{provider:'chatgpt-session'}}
  await hook(foreign,()=>{calls++})
  assert.equal(calls,5)
})

test('0.4 never installs an unbounded policy and unloading Remote cancels an active native delay',async()=>{
  let hook,dispose
  installRetries({on(_,callback){hook=callback},effect(fn){dispose=fn()}},()=>({retries:3}),true)
  const payload={...finish('error','SERVER'),retryPolicy:{mode:'always'}},before=payload.signal
  const wait=hook(payload,()=>new Promise(resolve=>{
    assert.equal(payload.retryPolicy.mode,'normal');assert.equal(payload.retryPolicy.maxRetries,3)
    payload.signal.addEventListener('abort',()=>resolve({kind:'retry'}),{once:true})
  }))
  dispose()
  assert.equal(await wait,undefined)
  assert.equal(payload.retryPolicy.mode,'always');assert.equal(payload.signal,before);assert.equal(before.aborted,false)
})

test('0.4 transient failures are normalized in reason only; cancellation, quota and uncertain outcomes never resubmit',async()=>{
  const {inspect,hook}=fixture(2,true)
  const e=finish('error','REMOTE_PROVIDER',{status:503,providerRetryAfterMs:9000}),before=e.reason
  const result=await inspect(e)
  assert.equal(result.policy.maxRetries,2);assert.equal(result.failure.code,'SERVER');assert.equal(result.failure.providerRetryAfterMs,9000)
  assert.equal(e.reason,before);assert.equal(e.retryPolicy,base);assert.equal('failure' in e,false)
  await assert.rejects(hook(e,async()=>{throw Error('downstream')}),/downstream/)
  assert.equal(e.reason,before);assert.equal(e.retryPolicy,base)
  for(const payload of [finish('aborted','TRANSPORT'),finish('error','ABORTED'),finish('error','REMOTE_UNCERTAIN'),
    {...finish('error','EMPTY_RESPONSE'),usage:{inputTokens:123,outputTokens:0}},
    finish('error','QUOTA',{status:429}),finish('error','SERVER',{status:401}),finish('error','TIMEOUT',{status:403}),
    finish('error','IMAGE_OFFLOAD_REQUIRED'),finish('error','CONTEXT_WINDOW_EXCEEDED')]) {
    assert.equal((await inspect(payload)).policy,undefined)
    assert.equal(payload.retryPolicy,base)
  }
})

test('defaults use DSH exponential jitter for transient failures only', async()=>{
  const {inspect}=fixture()
  for (const code of ['TIMEOUT','RATE_LIMIT','SERVER','EMPTY_RESPONSE','TRANSPORT','STREAM_CLOSED','CATALOG_NETWORK','CATALOG_TIMEOUT']) {
    const payload=event(code), original=payload.failure
    const {policy,failure}=await inspect(payload)
    assert.equal(policy.maxRetries,10);assert.ok(policy.retryableCodes.includes(failure.code))
    assert.equal(policy.initialDelayMs*(1-policy.jitterRatio),2000)
    assert.equal(policy.initialDelayMs*(1+policy.jitterRatio),3000)
    assert.equal(policy.maxDelayMs,30000)
    assert.equal(payload.failure,original);assert.equal(payload.retryPolicy,base)
    assert.ok(Object.isFrozen(policy) && Object.isFrozen(policy.retryableCodes))
  }
})

test('permanent, ambiguous and misleading failures delegate without a retry policy',async()=>{
  const {inspect}=fixture()
  for (const code of ['AUTH','QUOTA','PI_AI_ERROR','CONTEXT_WINDOW_EXCEEDED','REQUEST_TOO_LARGE',
    'CONTENT_FILTER','INVALID_REQUEST','INVALID_TOOL_ARGUMENTS','ABORTED','REMOTE_ROUTE',
    'IMAGE_LIMIT','REMOTE_ATTACHMENT','REMOTE_UNCLASSIFIED','GATEWAY_STREAM','UNKNOWN','REMOTE_PROVIDER']) {
    const payload=event(code)
    assert.deepEqual(await inspect(payload),{policy:undefined,failure:payload.failure})
  }
  for (const status of [400,401,403,413,501,505,-1,NaN,'429']) {
    assert.equal((await inspect(event('SERVER',{status}))).policy,undefined)
    assert.equal((await inspect(event('REMOTE_PROVIDER',{status}))).policy,undefined)
  }
  assert.equal((await inspect(event('QUOTA',{status:429}))).policy,undefined)
  assert.equal((await inspect(event('REMOTE_PROVIDER',{status:503,message:'Генерация остановлена'}))).policy,undefined)
})

test('known transport errors and old gateway HTTP signals get precise codes; Retry-After survives',async()=>{
  const {inspect}=fixture(4)
  for(const [status,code] of [[429,'RATE_LIMIT'],[408,'TIMEOUT'],[500,'SERVER'],[503,'SERVER'],[504,'TIMEOUT']]) {
    const payload=event('REMOTE_PROVIDER',{status,providerRetryAfterMs:31000})
    const {failure,policy}=await inspect(payload)
    assert.deepEqual(failure,{...payload.failure,code});assert.equal(policy.maxRetries,4)
  }
  for(const [message,code] of [['Нет связи с удалённым шлюзом. Запрос не повторён.','TRANSPORT'],
    ['Превышено время ожидания ответа шлюза.','TIMEOUT'],['Очередь туннеля заполнена. Запрос не отправлен.','RATE_LIMIT']]) {
    assert.equal((await inspect(event('UNKNOWN',{message}))).failure.code,code)
    assert.equal((await inspect(event('UNKNOWN',{message:message+' extra'}))).policy,undefined)
  }
})

test('no change to other providers, preflight or explicit bounded policies',async()=>{
  const {inspect}=fixture()
  for (const extra of [{provider:'chatgpt-session'}, {provider:'llm-remote-other'},
    {retryPolicy:undefined}, {retryPolicy:{mode:'disabled'}},
    {retryPolicy:{...base,maxRetries:3}}, {retryPolicy:{...base,retryableCodes:['TRANSPORT']}}]) {
    const payload={...event('TIMEOUT'),...extra}
    assert.deepEqual(await inspect(payload),{policy:payload.retryPolicy,failure:payload.failure})
  }
  const disabled={...event('TIMEOUT'),retryPolicy:{...base,maxRetries:0}}
  assert.equal((await inspect(disabled)).policy,undefined)
  for(const n of [0,-1,11,1.2,'10',Infinity]) assert.equal((await fixture(n).inspect(event('TIMEOUT'))).policy,undefined)
})

for (const modern of [false,true]) test(`${modern?'0.4':'0.3'} cancellation and hard failures override even an always policy`,async()=>{
  const {hook,inspect}=fixture(4,modern)
  const payload=(code,fields={})=>({...(modern?finish('error',code,fields):event(code,fields)),retryPolicy:{mode:'always'}})
  const allowed=await inspect(payload('SERVER',{status:503}))
  assert.equal(allowed.policy.mode,'normal');assert.equal(allowed.policy.maxRetries,4)
  for(const item of [payload('QUOTA',{status:429}),payload('AUTH'),payload('SERVER',{status:401}),payload('TIMEOUT',{status:403}),
    payload('REMOTE_UNCERTAIN'),payload('ABORTED'),payload('UNKNOWN'),payload('REMOTE_PROVIDER')]) {
    await hook(item,()=>{assert.equal(item.retryPolicy,undefined)})
    assert.equal(item.retryPolicy.mode,'always')
  }
  for(const retryPolicy of [base,{mode:'always'}]) {
    const item={...payload('TIMEOUT'),signal:AbortSignal.abort(),retryPolicy}
    const action=await hook(item,()=>{assert.equal(item.retryPolicy,undefined);return {kind:'retry'}})
    assert.equal(action,undefined);assert.equal(item.retryPolicy,retryPolicy)
  }
})

test('concurrent agents retain separate budgets; edits never reset the current step counter',async()=>{
  const {inspect,config}=fixture(2), a=event('SERVER'), b=event('TIMEOUT')
  const first=(await inspect(a)).policy
  config.retries=8
  const [next,other]=await Promise.all([inspect({...a,failure:b.failure}),inspect(b)])
  assert.equal(next.policy,first);assert.equal(next.policy.maxRetries,2);assert.equal(other.policy.maxRetries,8)
  assert.equal((await inspect({...a,step:2})).policy.maxRetries,8)
  config.retries=3
  assert.equal((await inspect({...a,turn:2})).policy.maxRetries,3)
  config.retries=0
  assert.equal((await inspect(b)).policy,undefined)
})

test('the legacy add-on cannot double the budget or re-enable unknown failures in either registration order',async()=>{
  // Model only its documented policy guard and output shape, never load or run
  // a third-party plugin from an exported session.
  const oldPolicy={mode:'normal',maxRetries:10,initialDelayMs:2000,maxDelayMs:30000,jitterRatio:0,
    retryableCodes:[...base.retryableCodes,'REMOTE_PROVIDER','STREAM_CLOSED']}
  const {hook}=fixture(3)
  for(const legacyFirst of [true,false]) for(const code of ['SERVER','REMOTE_PROVIDER','AUTH']) {
    const e=event(code), original=e.failure
    let invocations=0
    const execute=()=>{
      invocations++
      if(code==='SERVER') assert.equal(e.retryPolicy.maxRetries,3)
      else assert.equal(e.retryPolicy,undefined)
      return 'one decision'
    }
    const addon=async next=>{
      if(e.retryPolicy?.mode!=='normal'||e.retryPolicy.retryableCodes.includes('REMOTE_PROVIDER'))return next()
      const saved=e.retryPolicy;e.retryPolicy=oldPolicy
      try{return await next()}finally{e.retryPolicy=saved}
    }
    assert.equal(await (legacyFirst?addon(()=>hook(e,execute)):hook(e,()=>addon(execute))),'one decision')
    assert.equal(invocations,1);assert.equal(e.failure,original);assert.equal(e.retryPolicy,base)
  }
})

test('downstream error restores the original failure and registered policy',async()=>{
  const {hook}=fixture(),e=event('UNKNOWN',{message:'Remote LLM disconnected'}), original=e.failure
  await assert.rejects(hook(e,async()=>{assert.equal(e.failure.code,'TRANSPORT');throw Error('downstream')}),/downstream/)
  assert.equal(e.retryPolicy,base);assert.equal(e.failure,original)
})
