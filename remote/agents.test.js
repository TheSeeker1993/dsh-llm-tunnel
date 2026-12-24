import test from 'node:test'
import assert from 'node:assert/strict'
import { agentPreferences } from './agents.js'
import { provider, createRemote, childKey } from './adapter.js'
import { settingsRoute } from './index.js'

const local = {provider:'local',model:'keep'}
const clear = {allowed:[],defaultModel:null}
const account = id=>({id,provider:'chatgpt-session',label:id,models:['astra','sol'].map(name=>({
  id:name,name,reasoning:{efforts:['low','high'].map(id=>({id,name:id})),defaultEffort:'low'}
}))})
async function fixture(initial={}) {
  const options={id:'subagent-model-selection-settings',name:'@deepseek-ai/dsh-tool-subagent/model-selection-settings',config:structuredClone(initial)}
  const editor={entries:()=>[{options}],async edit(entry,change){entry.options.config=change(structuredClone(entry.options.config))}}
  const ctx={get:key=>key==='configEditor'?editor:{},fiber:{},emit(){}}
  const table=new Map();table.put=table.set.bind(table)
  const sent=[]
  let arrived
  const all=new Promise(resolve=>{arrived=resolve})
  const bridge={status:()=>({state:'connected',active:12,queued:3,limit:32}),catalog:async()=>['A','B'].map(account),
    async *stream(id,args){sent.push({id,...args}); if(sent.length===12) arrived(); await all; yield {type:'finish',reason:{kind:'stop'}}}}
  const remote=createRemote(class {},bridge,'100.64.1.1',()=>{},()=>options.config.defaultModel)
  const agents=agentPreferences(ctx,table,remote)
  const [a,b]=(await remote.read()).rows
  const pair=(row,i)=>({provider,model:row.models[i].id})
  const sol=pair(b,1),astra=pair(a,0),choice={...sol,reasoningEffort:'high'}
  const save=value=>agents.save({revision:agents.get().revision,...value})
  const legacy=policy=>{
    const {enabled,allowedModels,defaultModel}=initial
    table.set('routes',JSON.stringify({base:{enabled,allowedModels,defaultModel},policy}))
    if(policy.defaultModel) options.config.defaultModel={provider,model:childKey(policy.defaultModel.model,policy.defaultModel.reasoningEffort)}
    if(policy.allowed.length) {
      options.config.enabled=true;options.config.allowedModels=[...(enabled?allowedModels:[]),...policy.allowed]
    }
  }
  return {ctx,table,agents,legacy,save,options,bridge,remote,editor,sent,astra,sol,choice}
}
test('Astra and another independent chat stay distinct alongside 10 Sol high agents', {timeout:3000}, async()=>{
  const {agents,save,legacy,options,remote,table,ctx,astra,sol,choice,sent}=await fixture()
  const expected={defaultModel:choice,allowed:[astra,sol]}
  legacy(expected)
  const restored=agentPreferences(ctx,table,remote).get()
  assert.equal(restored.conflict,false);assert.deepEqual(restored,agents.get())
  assert.deepEqual(restored.defaultModel,choice);assert.deepEqual(restored.allowed,[astra,sol])
  const child=options.config.defaultModel
  const meta=await remote.adapter.resolveModel(provider,child.model)
  assert.equal(meta.reasoning.defaultEffort,'high');assert.equal(meta.id,child.model)
  assert.equal((await remote.adapter.resolveModel(provider,sol.model)).reasoning.defaultEffort,'low')
  assert.ok((await remote.adapter.listModels()).some(m=>m.id===child.model))
  const run=(route,id)=>Array.fromAsync(remote.adapter.stream({...route,sessionId:id,messages:[{role:'user',content:[{type:'text',text:id}]}]}))
  await Promise.all([run(astra,'parent'),run({...sol,reasoningEffort:'low'},'second'),...Array.from({length:10},(_,i)=>run(child,'child'+i))])
  assert.equal(sent.length,12)
  for (const {id,model,reasoningEffort,sessionId,messages} of sent) {
    assert.equal(messages[0].content[0].text,sessionId)
    assert.deepEqual([id,model,reasoningEffort],sessionId==='parent'?['A','astra',undefined]:['B','sol',sessionId==='second'?'low':'high'])
  }
  await save(clear);assert.deepEqual(options.config,{})
})
for (const enabled of [true,false]) test(`preserve native routes and existing enabled=${enabled} after offline removal`,async()=>{
  const initial={enabled,allowedModels:[local],defaultModel:local,other:'unchanged'}
  const {save,legacy,options,choice,sol,bridge}=await fixture(initial)
  legacy({defaultModel:choice,allowed:[sol]})
  assert.deepEqual(options.config.allowedModels,enabled?[local,sol]:[sol])
  bridge.status=()=>({state:'closed'})
  await assert.rejects(save({defaultModel:choice,allowed:[]}))
  await save(clear);assert.deepEqual(options.config,initial)
})
test('reject stale changes, wrong peer, unoffered effort and duplicate routes; preserve outside edits',async()=>{
  const {agents,save,legacy,options,sol,choice,remote}=await fixture()
  const old=agents.get()
  for (const value of [{...clear,allowed:[sol,sol]},{...clear,allowed:[local]},{...clear,defaultModel:{...choice,reasoningEffort:'not-real'}},
    {...clear,defaultModel:{provider,model:'remote-'+'a'.repeat(64)}}]) await assert.rejects(save(value))
  await assert.rejects(remote.adapter.resolveModel(provider,sol.model+'--agent-effort-not-real'))
  legacy({defaultModel:choice,allowed:[sol]});await assert.rejects(agents.save(old))
  options.config.allowedModels.push(local);options.config.defaultModel=local
  assert.equal(agents.get().conflict,true);await assert.rejects(save({defaultModel:null,allowed:[sol]}))
  await save(clear);assert.deepEqual(options.config,{enabled:true,allowedModels:[local],defaultModel:local})
})
test('parallel model checks share a single catalog and cancel independently',async()=>{
  const {bridge,remote,sol}=await fixture()
  let calls=0
  const gate=Promise.withResolvers(),c=new AbortController()
  bridge.catalog=async signal=>{calls++;await gate.promise;signal.throwIfAborted();return [account('B')]}
  const first=remote.read(c.signal,true)
  const others=Array.from({length:10},()=>remote.read(new AbortController().signal,true))
  c.abort();await assert.rejects(first,{name:'AbortError'});gate.resolve()
  for (const data of await Promise.all(others)) assert.ok(data.routes.has(sol.model))
  assert.equal(calls,1)
  bridge.status=()=>({state:'connected',epoch:2})
  await remote.read(); assert.equal(calls,2)
})

test('settings require a nonce and explicit write; report real queue counters',async()=>{
  const {ctx,agents,bridge,remote,legacy,choice,options}=await fixture()
  const route=settingsRoute(ctx,{},bridge,remote,undefined,agents),url='http://localhost/api/dsh-llm-remote'
  const {nonce,agentPolicy,active,queued,limit}=await (await route.fetch(new Request(url))).json()
  assert.deepEqual([active,queued,limit],[12,3,32]);assert.deepEqual(options.config,{})
  const send=key=>route.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json','x-llm-remote':key},body:JSON.stringify({action:'agents',agentPolicy:{...agentPolicy,defaultModel:choice}})}))
  assert.equal((await send('bad')).status,403);assert.deepEqual(options.config,{})
  assert.equal((await send(nonce)).status,400)
  legacy({defaultModel:choice,allowed:[]})
  const reset=()=>route.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json','x-llm-remote':nonce},body:JSON.stringify({action:'agents',agentPolicy:{revision:agents.get().revision,...clear}})}))
  assert.equal((await reset()).status,200);assert.equal((await reset()).status,409);assert.deepEqual(options.config,{})
})

test('model type confirmation replaces old remote slots, retains enabled local routes, and is reversible',async()=>{
  const previous={provider,model:'remote-'+'f'.repeat(64)}
  const initial={enabled:true,allowedModels:[previous,local],defaultModel:local,other:'keep'}
  const {ctx,agents,options,bridge,remote,save}=await fixture(initial)
  bridge.catalog=async()=>['A','B'].map(id=>({...account(id),models:account(id).models.map(m=>({...m,context:{contextWindow:500000}})),
    agentCatalog:[{id:'sol',efforts:['low','high']},...(id==='A'?[{id:'astra',efforts:['high']}]:[])]}))
  const api=settingsRoute(ctx,{},bridge,remote,undefined,agents),url='http://localhost/api/dsh-llm-remote'
  const {nonce,agentModels,...others}=await (await api.fetch(new Request(url+'?agentModels'))).json()
  assert.deepEqual(others,{});assert.deepEqual(agentModels.map(m=>m.id),['astra','sol'])
  assert.doesNotMatch(JSON.stringify(agentModels),/label|account|remote-|chatgpt:/)
  const sol={provider,model:'sol'},astra={provider,model:'astra'}
  const req=policy=>api.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json','x-llm-remote':nonce},body:JSON.stringify({action:'agents',agentPolicy:policy})}))
  for (const invalid of [[sol,sol],[local],[previous],[{provider,model:'sol--ctx-272k'}],[{provider,model:'missing'}]]) await assert.rejects(save({defaultModel:null,allowed:invalid}))
  assert.deepEqual(options.config,initial)
  const policy={defaultModel:null,allowed:[sol],revision:agents.get().revision}
  assert.equal((await req(policy)).status,200)
  assert.equal((await req(policy)).status,409)
  assert.deepEqual(options.config,{...initial,allowedModels:[local,sol]})
  assert.equal(agents.get().conflict,false)
  await save({defaultModel:null,allowed:[sol,astra]});assert.deepEqual(options.config.allowedModels,[local,sol,astra])
  bridge.status=()=>({state:'closed'})
  await save(clear);assert.deepEqual(options.config,initial)
})

test('inactive allowlists are not silently enabled while confirming remote types',async()=>{
  const initial={enabled:false,allowedModels:[local]}
  const {options,bridge,save}=await fixture(initial)
  bridge.catalog=async()=>[{...account('A'),models:[{...account('A').models[1],context:{contextWindow:500000}}],agentCatalog:[{id:'sol',efforts:['high']}]}]
  const allowed=[{provider,model:'sol'}]
  await save({defaultModel:null,allowed});assert.deepEqual(options.config,{enabled:true,allowedModels:allowed})
  await save(clear);assert.deepEqual(options.config,initial)
})
