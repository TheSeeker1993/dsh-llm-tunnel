import assert from 'node:assert/strict'
import test from 'node:test'
import { chatRouting } from './routing.js'
import { createRemote,provider } from './adapter.js'
import { settingsRoute } from './index.js'

const sol='gpt-6.2-sol', astra='gpt-6.3-astra', extra='gpt-6.1-terra'
const levels=['low','medium','high','xhigh','max','ultra','persistent']
const account=id=>({id,provider:'chatgpt-session',label:'Private label',
  agentCatalog:[{id:astra,efforts:levels},{id:sol,efforts:levels.slice(0,-1)},...(id==='A'?[{id:extra,efforts:['medium','high']}]:[])],
  models:[astra,sol,sol+'--ctx-272k',sol+'--ctx-872k',extra,'gpt-unconfirmed'].map(id=>({id,name:id,
    context:{contextWindow:id===astra||id.endsWith('272k')?272000:id.endsWith('872k')?872000:500000},
    reasoning:{efforts:levels.map(id=>({id,name:id})),defaultEffort:'high'}}))})
const pair=(model,reasoningEffort='high')=>({provider,model,reasoningEffort})
function makeAgent(id,initial,parentSession,kind='spawn') {
  const events=parentSession?[{type:'subagent/descriptor',data:{mode:'continuable',provider:kind}}]:[]
  const session={id,header:{origin:parentSession?'subagent':undefined,isSeeded:false,parentSession},firstLiveSeq:0,
    ownEvents:()=>events,snapshotEvents:i=>events.slice(i),get seq(){return events.length}}
  let value=initial
  return {id,session,model:{current:()=>({...value}),select(next){value=next;events.push({type:'model/selection',data:next})}}}
}
async function setup() {
  const state={epoch:1,state:'connected'},sent=[]
  const bridge={status:()=>state,catalog:async()=>['A','B'].map(account),
    async *stream(id,o){sent.push([id,o.model,o.reasoningEffort]);yield {type:'finish',reason:{kind:'stop'}}}}
  const remote=createRemote(class {},bridge,'100.64.1.1',()=>{},undefined,undefined,{attempts:0,allowed:()=>state.allowed})
  const [a,b]=(await remote.read()).rows.map(r=>r.models.map(m=>m.id))
  state.allowed=[...a,...b].map(id=>({provider,model:id}))
  const A=makeAgent('chat-A',pair(a[0],'persistent')),B=makeAgent('chat-B',pair(b[0]))
  const agents=new Map([[A.id,A],[B.id,B]])
  const hooks={}, services={agents,systemPrompt:{section:s=>{hooks.prompt=s.text}},subagentModelSelection:{allowedRoutes:()=>state.allowed,defaultRoute:()=>state.default}}
  const ctx={fiber:{},get:k=>services[k],on:(k,f)=>hooks[k]=f,effect:f=>f(),llm:{async resolveCallConfig(route){
    await remote.adapter.resolveModel(route.provider,route.model);return route
  }}}
  chatRouting(ctx,remote)
  const api=settingsRoute(ctx,{},bridge,remote,null,{get:()=>null})
  const request=async (body,nonce)=>api.fetch(new Request('http://localhost/api/dsh-llm-remote',body?{
    method:'POST',headers:{'content-type':'application/json','x-llm-remote':nonce},body:JSON.stringify(body)}:{}))
  async function spawn(parent,description='task',initial=state.default??parent.model.current(),options={}) {
    const child=makeAgent('child',initial,parent.id,options.kind)
    if (options.seeded) {
      child.session.header.isSeeded=true
      child.session.firstLiveSeq=child.session.inheritedEventCount=3
    }
    const run=async()=>{
      await Promise.resolve()
      await hooks['agent/created']({agent:child,source:options.source??'startup'})
      return child.model.current()
    }
    return hooks['tools/execute']({name:options.tool??'subagent',agent:parent,arguments:{description,...options.args}},run)
  }
  return {a,b,A,B,remote,spawn,request,hooks,state,ctx,sent,bridge}
}

test('parent using Sol 272K or 872K does not leak its window to Sol medium; actual dispatch uses the bare id',async()=>{
  const {a,A,spawn,remote,sent}=await setup()
  for(const key of [a[2],a[3],a[0]]) {
    A.model.select(pair(key))
    for (const tag of ['[gpt-6.2-sol:medium] work','[medium] check']) {
      const route=await spawn(A,tag)
      assert.deepEqual(route,pair(a[1],'medium'))
      const m=await remote.adapter.resolveModel(provider,route.model)
      assert.equal(m.context.contextWindow,500000)
      await Array.fromAsync(remote.adapter.stream({...route,messages:[]}))
      assert.deepEqual(sent.at(-1),['A',sol,'medium'])
    }
    assert.deepEqual(A.model.current(),pair(key))
  }
})
test('account prompt lists only confirmed native IDs and supported levels; no private data or other accounts',async()=>{
  const {A,B,a,hooks,state}=await setup()
  const text=hooks.prompt({session:A.session})
  assert.match(text,/gpt-6.2-sol 500000 tokens: low,medium,high,xhigh,max,ultra/)
  assert.match(text,/gpt-6.1-terra 500000 tokens: medium,high/)
  assert.doesNotMatch(text,/Private|--ctx-|gpt-unconfirmed|remote-[a-f0-9]{64}/)
  assert.doesNotMatch(hooks.prompt({session:B.session}),/terra/)
  state.allowed=[pair(a[2])];assert.doesNotMatch(hooks.prompt({session:A.session}),/gpt-6.2-sol/)
})
test('concurrent launches use independent model and depth selections, without tickets or a global default',async()=>{
  const {a,b,A,B,spawn}=await setup()
  const routes=await Promise.all([A,B].flatMap(parent=>levels.map(level=>spawn(parent,`[${astra}:${level}] work`))))
  assert.deepEqual(routes,[a,b].flatMap(keys=>levels.map(level=>pair(keys[0],level))))
  assert.deepEqual(await spawn(A,'[diagnostic] work'),pair(a[0]))
  assert.deepEqual(await spawn(A,`[${extra}:medium] work`),pair(a[4],'medium'))
  assert.deepEqual(await spawn(A,'unmarked'),A.model.current())
  assert.deepEqual(await spawn(A,'[QA:UE] geometry'),A.model.current())
  for(const tag of [`[${sol}:persistent]`,`[${extra}:max]`,`[${sol}--ctx-272k:low]`,'[gpt-unconfirmed]','[gpt-unknown:medium]']) {
    await assert.rejects(spawn(A,tag),/отменён/)
  }
  await assert.rejects(spawn(B,`[${extra}:medium]`),/отменён/)
})
test('native explicit and workflow routes cannot leak to a different account; effort is preserved',async()=>{
  const {a,b,A,spawn,state}=await setup()
  state.allowed=[pair(a[0]),pair(a[1]),pair(a[2])]
  for (const options of [{args:pair(a[2])},{tool:'workflow'}]) {
    await assert.rejects(spawn(A,'task',pair(b[1]),options),/отменён/)
    await assert.rejects(spawn(A,'task',{provider:'local',model:'sol'},options),/отменён/)
    assert.deepEqual(await spawn(A,'task',pair(a[2],'medium'),options),pair(options.args?a[2]:a[1],'medium'))
    assert.deepEqual(await spawn(A,'task',pair(a[0],'persistent'),options.args?{args:pair(a[0])}:options),pair(a[0],'persistent'))
  }
  state.allowed=[pair(a[2])]
  await assert.rejects(spawn(A,`[${sol}:medium]`),/отменён/)
  assert.deepEqual(await spawn(A,'task',pair(a[2]),{args:pair(a[2])}),pair(a[2]))
  await assert.rejects(spawn(A,'task',pair(a[1]),{args:pair(a[1])}),/отменён/)
})
test('legacy ticket, toggle and write actions cannot redirect the next child',async()=>{
  const {a,b,A,spawn,request}=await setup()
  const data=await (await request()).json()
  assert.ok(!('autoAgents' in data || 'ticket' in data))
  for (const action of ['ticket','autoAgents','agents']) {
    assert.equal((await request({action,sessionId:A.id,model:b[1]},data.nonce)).status,400)
  }
  assert.deepEqual(await spawn(A),A.model.current())
})
test('no change for resume, fork or local chat; loss of authorization or connection stops startup',async()=>{
  const {a,b,A,spawn,state,ctx}=await setup()
  const native=pair(b[1])
  assert.deepEqual(await spawn(A,'task',native,{source:'resume'}),native)
  await assert.rejects(spawn(A,'task',native,{kind:'fork',tool:'subagent_fork'}),/отменён/)
  const local=makeAgent('local',{provider:'local',model:'local'})
  assert.deepEqual(await spawn(local,'task',native),native)
  state.state='disconnected';await assert.rejects(spawn(A),{code:'REMOTE_OFFLINE'})
  state.state='connected';const task=spawn(A);A.model.select(pair(a[1]));A.model.select(pair(a[0],'persistent'));await assert.rejects(task,/отменён/)
  ctx.llm.resolveCallConfig=async r=>{state.allowed=[pair(a[0])];return r}
  await assert.rejects(spawn(A,`[${sol}:medium]`),/отменён/)
})
test('fresh default, inherited reasoning, explicit window and profile precedence are independent on every delegation',async()=>{
  const {a,b,A,B,state,spawn,ctx}=await setup()
  const inherited=pair(a[3],'xhigh'); A.model.select(inherited)
  assert.deepEqual(await spawn(A),inherited)
  state.default={provider,model:a[1]}
  assert.deepEqual(await spawn(A,'[diagnostic] task'),state.default)
  await assert.rejects(spawn(B),/отменён/)
  state.allowed=[pair(a[0]),pair(b[1]),pair(sol)]
  const args={provider,model:a[0],reasoning_effort:'low'}
  assert.deepEqual(await spawn(A,'[medium]',pair(a[0],'low'),{args}),pair(a[0],'low'))
  await assert.rejects(spawn(A,'task',pair(a[0],'xhigh'),{args}),/отменён/)
  await assert.rejects(spawn(A,'task',pair(b[1]),{args:pair(b[1])}),/отменён/)
  state.default={provider,model:sol}
  assert.deepEqual(await spawn(B,'[diagnostic]'),pair(b[1]))
  state.default={provider:'deepseek',model:'flash'}
  await assert.rejects(spawn(A),/отменён/)
  state.default={provider,model:a[1]}
  ctx.llm.resolveCallConfig=async r=>{state.default=undefined;return r}
  await assert.rejects(spawn(A),/отменён/)
})
test('first-step seeded and empty forks preserve inheritance; no cross-slot or mixed history',async()=>{
  const {a,b,A,state,spawn}=await setup()
  for (const seeded of [true,false]) {
    const options={kind:'fork',tool:'subagent_fork',seeded}
    assert.deepEqual(await spawn(A,'[medium]',undefined,options),A.model.current())
    state.allowed=[pair(sol),pair(b[1])]
    const args={provider,model:sol,reasoning_effort:'medium'}
    assert.deepEqual(await spawn(A,'[diagnostic]',pair(sol,'medium'),{...options,args}),pair(a[1],'medium'))
    await assert.rejects(spawn(A,'task',pair(b[1]),{...options,args:pair(b[1])}),/отменён/)
    const external={provider:'deepseek',model:'v4'}
    await assert.rejects(spawn(A,'task',external,{...options,args:external}),/отменён/)
  }
})
test('a temporary missing account report is not equivalent to unrestricted access',async()=>{
  const {remote,A,spawn,bridge}=await setup()
  bridge.catalog=async()=>[{...account('A'),agentCatalog:null}]
  await remote.read(undefined,true)
  await assert.rejects(spawn(A),{code:'REMOTE_CATALOG'})
})

test('description tags never expand disabled or revoked native grants; inheritance and Host default are independent',async()=>{
  const {a,A,state,spawn,hooks,ctx}=await setup()
  state.allowed=undefined
  assert.doesNotMatch(hooks.prompt({session:A.session}),/gpt-6.2-sol/)
  await assert.rejects(spawn(A,`[${sol}:low]`),/отменён/)
  assert.deepEqual(await spawn(A,`[${astra}:high]`),pair(a[0]))
  state.default={provider,model:a[1]}
  assert.deepEqual(await spawn(A,'[diagnostic]'),state.default)
  state.default=undefined;state.allowed=[pair(a[1])]
  assert.deepEqual(await spawn(A),A.model.current())
  await assert.rejects(spawn(A,`[${astra}:high]`),/отменён/)
  ctx.llm.resolveCallConfig=async r=>{state.allowed=undefined;return r}
  await assert.rejects(spawn(A,`[${sol}:low]`),/отменён/)
})

test('one approved family launches on each parent account, never through an unbound route',async()=>{
  const {a,b,A,B,state,spawn,remote,sent,hooks}=await setup()
  state.allowed=[pair(sol),pair(extra)]
  const route=pair(sol,'medium')
  const children=await Promise.all([A,B].map(p=>spawn(p,'work',route,{args:{provider,model:sol,reasoning_effort:'medium'}})))
  assert.deepEqual(children,[pair(a[1],'medium'),pair(b[1],'medium')])
  for (const c of children) await Array.fromAsync(remote.adapter.stream({...c,messages:[]}))
  assert.deepEqual(sent,[['A',sol,'medium'],['B',sol,'medium']])
  assert.match(hooks.prompt({session:B.session}),/use provider llm-remote/)
  assert.doesNotMatch(hooks.prompt({session:B.session}),/astra|terra|Private label/)
  await assert.rejects(spawn(B,'work',pair(extra,'medium'),{args:pair(extra)}),/отменён/)
  await assert.rejects(spawn(A,`[${astra}:high] task`),/отменён/)
  await assert.rejects(Array.fromAsync(remote.adapter.stream({...route,messages:[]})),/unavailable/)
  await assert.rejects(spawn(makeAgent('local',{provider:'local',model:'other'}),'work',route,{args:route}),/отменён/)
  assert.equal(sent.length,2)
})

test('simultaneous native discovery is isolated by chat; outside discovery the normal picker still has both accounts',async()=>{
  const {A,B,state,hooks,remote}=await setup()
  state.allowed=[pair(sol),pair(extra)]
  const discover=(agent,fn)=>hooks['tools/execute']({name:'list_subagent_models',agent,arguments:{provider}},fn)
  const [first,second]=await Promise.all([A,B].map(p=>discover(p,()=>remote.adapter.listModels())))
  assert.deepEqual(first.map(m=>m.id),[sol,extra]);assert.deepEqual(second.map(m=>m.id),[sol])
  assert.doesNotMatch(JSON.stringify([first,second]),/Private|chatgpt:|remote-[a-f0-9]{64}/)
  const exact=await discover(A,()=>remote.adapter.resolveModel(provider,sol))
  assert.equal(exact.id,sol);assert.equal(exact.context.contextWindow,500000)
  await assert.rejects(discover(B,()=>remote.adapter.resolveModel(provider,extra)))
  assert.ok((await remote.adapter.listModels()).some(m=>m.name.includes('Private label')))
  state.allowed=undefined
  const allA=await discover(A,()=>remote.adapter.listModels())
  assert.ok(allA.length && allA.every(m=>remote.cachedAccount(m.id)?.id==='A'))
  await assert.rejects(discover(A,()=>remote.adapter.resolveModel(provider,B.model.current().model)))
  A.model.select(pair('remote-'+'f'.repeat(64)))
  assert.deepEqual(await discover(A,()=>remote.adapter.listModels()),[])
})

test('typed routes require fresh account confirmation; stale catalogs, revocation and an unsupported depth fail closed',async()=>{
  const {A,state,ctx,spawn,bridge}=await setup()
  state.allowed=[pair(sol)]
  const run=()=>spawn(A,'work',pair(sol,'medium'),{args:pair(sol)})
  bridge.catalog=async()=>[{...account('A'),agentCatalog:undefined},account('B')]
  await assert.rejects(run(),/отменён/)
  bridge.catalog=async()=>[{...account('A'),agentCatalog:[{id:sol,efforts:['low']}]},account('B')]
  await assert.rejects(run(),/отменён/)
  bridge.catalog=async()=>[account('A'),account('B')]
  ctx.llm.resolveCallConfig=async r=>{state.allowed=undefined;return r}
  await assert.rejects(run(),/отменён/)
})
