import test from 'node:test'
import assert from 'node:assert/strict'
import { chatRouting } from './routing.js'
import { mixedPolicy } from './mixed.js'

const kimi={provider:'kimi-coding',model:'k3.2-flash'},ds={provider:'deepseek-account',model:'v4'}
const root={provider:'llm-remote',model:'bound',reasoningEffort:'high'}
const worker={...kimi,reasoningEffort:'high'}
const req={...kimi,reasoning_effort:'high'}
function fixture(){
  const agents=new Map(),table=new Map(),hooks={},sent=[],approvals=[]
  table.put=async(k,v)=>table.set(k,v)
  const state={allowed:[kimi,ds],catalog:true,epoch:1,approval:'rejected',lookups:0,bridgeCalls:0}
  const create=(id,route,parentSession)=>{
    const events=[]
    const a={id,session:{id,seq:0,header:{origin:parentSession?'subagent':undefined,parentSession},firstLiveSeq:0,
      snapshotEvents:()=>events,ownEvents:()=>[{type:'subagent/descriptor',data:{mode:'continuable',provider:'spawn'}}]},
      model:{current:()=>({...route}),select:v=>{route=v;events.push({type:'model/selection'})}}}
    agents.set(id,a);return a
  }
  const parent=create('parent',root)
  const services={agents,subagentModelSelection:{allowedRoutes:()=>state.allowed},
    approval:{request:async r=>{approvals.push(r);return state.approval}}}
  const ctx={get:k=>services[k],effect:f=>f(),on:(k,f)=>{(hooks[k]??=[]).push(f)},llm:{
    listProviders:()=>[kimi,ds].map(r=>({id:r.provider})),isModelInCatalog:async()=>{state.lookups++;return state.catalog},
    resolveModelInfo:async(provider,id)=>({provider,id,reasoning:{efforts:[{id:'high'}]}}),
    resolveCallConfig:async r=>{await state.during?.();return {...r,...state.overrides}},
  }}
  const row={provider:'chatgpt-session',id:'A',models:[]}
  const remote={available:()=>true,epoch:()=>state.epoch,cachedAccount:()=>row,agentRead:async()=>({rows:[row],routes:new Map([['bound',{upstream:row.provider,accountId:'A'}]])}),
    withAccount:(_key,_signal,_discovery,next)=>next(),stream(){state.bridgeCalls++}}
  const policy=mixedPolicy(ctx,table,remote);chatRouting(ctx,remote,policy)
  const run=async(k,exec,body)=>hooks[k].reduceRight((next,fn)=>()=>fn(exec,next),body)()
  const enable=(route=kimi,mode='explicit')=>policy.save({revision:policy.get().revision,enabled:true,routes:[{...route,mode}]})
  const signal=new AbortController().signal
  async function spawn(id,route=worker,args=req,callId=id){
    return run('tools/execute',{agent:parent,signal,name:'subagent',arguments:{...args,prompt:'control '+id},callId},async()=>{
      const child=create(id,route,parent.id)
      await run('agent/created',{agent:child,source:'startup',signal},()=>{})
      return child
    })
  }
  async function dispatch(agent,turn=1,change={}) {
    const request=await run('agent/request',{agent,turn,step:1,signal},async()=>agent.model.current())
    const options={...request,sessionId:agent.id,...change}
    const stream=hooks['llm/stream'][0](options,async function*(){
      if (options.provider==='llm-remote') remote.stream();else sent.push(options)
      yield 'done'
    })
    return Array.fromAsync(stream)
  }
  return {state,agents,policy,table,parent,sent,approvals,enable,spawn,dispatch,run,services}
}
test('migration is off and independent of previous reversible rules, stale or invalid writes cannot open routes',async()=>{
  const f=fixture();f.table.set('routes','unchanged')
  assert.equal(f.policy.get().enabled,false);assert.equal(f.state.lookups,0)
  await assert.rejects(f.spawn('one'));await assert.rejects(f.enable(ds))
  const old=f.policy.get();await f.enable();await assert.rejects(f.policy.save(old))
  assert.equal(f.table.get('routes'),'unchanged');assert.deepEqual(f.sent,[])
  f.table.set('mixed-v1','!');assert.equal(f.policy.get().enabled,false)
})
test('two independent Kimi high workers dispatch locally alongside one remote lead',async()=>{
  const f=fixture();await f.enable()
  const jobs=['A','B'].map(async id=>f.dispatch(await f.spawn(id)))
  await Promise.all([...jobs,f.dispatch(f.parent)])
  assert.deepEqual(f.sent.sort((a,b)=>a.sessionId.localeCompare(b.sessionId)),['A','B'].map(sessionId=>({...worker,sessionId})))
  assert.equal(f.state.bridgeCalls,1);assert.deepEqual(f.parent.model.current(),root)
  assert.doesNotMatch(JSON.stringify([...f.table]),/control/)
})
test('native discovery retains remote and allowed exact models but not other DSH routes',async()=>{
  const f=fixture();await f.enable()
  const list=(args,value)=>f.run('tools/execute',{name:'list_subagent_models',agent:f.parent,arguments:args},async()=>({value,isError:false,content:[]}))
  assert.equal((await list({},'llm-remote — Remote\nkimi-coding — Kimi\ndeepseek-account — Other')).value,'llm-remote — Remote\nkimi-coding — Kimi')
  assert.equal((await list({provider:kimi.provider},'kimi-coding/k3.2-flash — Flash\nkimi-coding/blocked — Other')).value,'kimi-coding/k3.2-flash — Flash')
  await assert.rejects(list(ds,'blocked'));f.state.allowed=[];await assert.rejects(list(kimi,'revoked'))
})
test('invalid effort, model substitution, missing args, changing parent, revoked or missing routes never dispatch',async()=>{
  for (const change of ['level','wrong','implicit','catalog','during','config','parent','late','stream','epoch']) {
    const f=fixture();await f.enable()
    if(change==='during') f.state.during=()=>{f.state.allowed=[]}
    if(change==='epoch') f.state.during=()=>{f.state.epoch++}
    if(change==='config') f.state.overrides={reasoningEffort:'low'}
    if(change==='catalog') f.state.catalog=false
    await assert.rejects(async()=>{
      const agent=await f.spawn('one',change==='wrong'?{...worker,...ds}:change==='level'?{...worker,reasoningEffort:'max'}:worker,
        change==='implicit'?{}:change==='level'?{...req,reasoning_effort:'max'}:req)
      if(change==='parent') f.parent.model.select(root)
      if(change==='late') f.state.allowed=[]
      await f.dispatch(agent,1,change==='stream'?{reasoningEffort:'low'}:{})
    },undefined,change)
    assert.deepEqual(f.sent,[]);assert.equal(f.state.bridgeCalls,0)
  }
})
test('only trusted allowed-once yields one dispatch, never grants web, another task or a resumed session',async()=>{
  const f=fixture();await f.enable(ds,'once')
  const launch=(id,callId=id)=>f.spawn(id,{...ds,reasoningEffort:'high'},{...ds,reasoning_effort:'high',approved:true},callId)
  for (const outcome of ['rejected','unavailable','cancelled',true]) {f.state.approval=outcome;await assert.rejects(launch(String(outcome)))}
  f.state.approval='allowed-once';const child=await launch('grant')
  assert.match(f.approvals.at(-1).displayReason.ru,/deepseek-account.*control grant/)
  await f.dispatch(child);await assert.rejects(f.dispatch(child));await assert.rejects(f.dispatch(child,2))
  await assert.rejects(launch('duplicate','grant'));await assert.rejects(f.dispatch({...child}))
  for (const name of ['web_search','web_fetch','subagent','workflow']) await assert.rejects(f.run('tools/execute',{name,agent:child},()=>f.sent.push(name)))
  delete f.services.approval;await assert.rejects(launch('no-service'))
  assert.equal(f.sent.length,1);assert.equal(f.state.bridgeCalls,0)
})
