// DSH_MODULES=<isolated node_modules> node --test remote/delegation.test.js
// Use DSH 0.4.0-rc.1 packages dsh-tool-subagent, dsh-tool-subagent-control,
// dsh-subagent, dsh-llm and their matching Cordis.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { chatRouting } from './routing.js'
import { createRemote,provider } from './adapter.js'

const root=process.env.DSH_MODULES
const load=name=>import(pathToFileURL(resolve(root,'@deepseek-ai',name,'lib/index.js')))
test('native DSH tool → SubagentRuntime → first-step fork and spawn → account-bound request', {skip:!root},async()=>{
  const {Context}=await load('cordis')
  const {LlmRuntime,LlmAdapter}=await load('dsh-llm')
  const {SubagentRuntime}=await load('dsh-subagent')
  const tool=await load('dsh-tool-subagent')
  const ctx=new Context(),tools=new Map(),agents=new Map(),sent=[],cuts=[]
  const models=['gpt-6.3-astra','gpt-6.2-sol']
  const slots=['A','B'].map(id=>({id,label:id,provider:'chatgpt-session',
    agentCatalog:models.map(id=>({id,efforts:['high','low']})),
    models:models.map(id=>({id,name:id,context:{contextWindow:500000},
      reasoning:{efforts:['high','low'].map(id=>({id,name:id})),defaultEffort:'high'}}))}))
  const bridge={close(){},status:()=>({state:'connected',epoch:1}),catalog:async()=>slots,
    async *stream(slot,options){sent.push([slot,options.model,options.reasoningEffort]);yield {type:'finish',reason:{kind:'stop'}}}}
  const allowed=models.map(model=>({provider,model}))
  let defaultModel
  ctx.provide('subagentModelSelection',{allowedRoutes:()=>allowed,defaultRoute:()=>defaultModel})
  new LlmRuntime(ctx)
  const remote=createRemote(LlmAdapter,bridge,'100.64.1.1',()=>{},()=>defaultModel,()=>false,{allowed:()=>allowed})
  ctx.llm.registerAdapter([provider],remote.adapter)
  const {rows}=await remote.read()
  ctx.provide('workingDirectory',{ensure:()=>process.cwd(),set(){}})
  ctx.provide('sessionPersistence',{})
  ctx.provide('sessionProjections',{register:def=>({stateOf:()=>def.init()})})
  ctx.provide('systemPrompt',{context(){},section(){},getContextOrder:()=>1})
  ctx.provide('tools',{register(def){tools.set(def.name,def);return ()=>tools.delete(def.name)}})
  // The actual DSH manager decides between create/createFromData, the fork
  // boundary and child setup. Stop after the first synthetic dispatch: no
  // driver, filesystem persistence, provider network, or live sessions.
  const stop=Error('end of synthetic activation')
  async function create({sessionId,meta,setup,signal},seed=0){
    const events=[]
    let cleared=false
    const agent={id:sessionId,ctx,inbox:{clear(){cleared=true}},
      session:{id:sessionId,header:{id:sessionId,...meta,isSeeded:seed>0},firstLiveSeq:seed,inheritedEventCount:seed,
        append:(type,data)=>events.push({type,data}),ownEvents:()=>events},
      model:{current:()=>events.findLast(e=>e.type==='model/selection')?.data,
        select:data=>events.push({type:'model/selection',data})}}
    await setup(ctx,agent)
    assert.equal(cleared,seed>0)
    await ctx.serial('agent/created',{agent,source:'startup',signal})
    const config=await ctx.llm.resolveCallConfig(agent.model.current(),signal)
    await Array.fromAsync(remote.adapter.stream({...config,signal,sessionId,messages:[]}))
    throw stop
  }
  ctx.provide('agents',{get:id=>agents.get(id),create,createFromData:(data,options)=>create({...data,...options},data.seed),
    turnBoundaryOf:()=>({openTurnStartSeq:1,lastStepBoundary:{kind:'start',seq:3}})})
  for (const row of rows) {
    const id=row.id
    const session={id,header:{id},seq:6,snapshotEvents:()=>[],readonlyView:()=>({fork(sessionId,{at,meta}){
      cuts.push([id,at]);return {sessionId,meta,seed:at+1}
    }})}
    agents.set(id,{ctx,id,session,options:{},model:{current:()=>({provider,model:row.models[0].id,reasoningEffort:'low'})}})
  }
  const fiber=await ctx.plugin(SubagentRuntime,{})
  await fiber.await()
  try {
    for (const name of ['spawn','fork']) {
      ctx.subagents.registerProvider({name,continuable:true,inheritsParentContext:name==='fork',capabilities:{agentOptions:true,depthLimit:true}})
      tool.apply(ctx,{provider:name,toolName:name==='fork'?'subagent_fork':'subagent',modelSelection:name==='spawn',modelDiscovery:name==='spawn'})
    }
    chatRouting(ctx,remote)
    const invoke=async(id,name,args)=>{
      const exec={agent:agents.get(id),name,arguments:args,signal:new AbortController().signal}
      return ctx.waterfall('tools/execute',exec,()=>tools.get(name).execute(exec.arguments,exec))
    }
    const run=(id,name,args={})=>assert.rejects(invoke(id,name,{description:'synthetic',prompt:'offline',...args}),error=>error===stop)
    assert.match(await invoke('A','list_subagent_models',allowed[0]),/low/)
    await Promise.all([run('A','subagent_fork'),run('B','subagent',{...allowed[1],reasoning_effort:'low'})])
    assert.deepEqual(cuts,[['A',2]])
    assert.deepEqual(sent.sort(),[['A',models[0],'low'],['B',models[1],'low']])
    defaultModel=allowed[1]
    await run('A','subagent',{description:'[diagnostic] task'})
    assert.deepEqual(sent.at(-1),['A',models[1],'high'])
    await run('B','subagent_fork')
    assert.deepEqual(sent.at(-1),['B',models[0],'low'])
    defaultModel={provider,model:rows[1].models[0].id}
    await assert.rejects(invoke('A','subagent',{description:'task',prompt:'offline'}),/отменён/)
    // Control tools stay on the home machine; mock only their local mailbox
    // and inventory. No second agent tree or model dispatch is needed.
    const controls=await load('dsh-tool-subagent-control')
    const delivered=[]
    controls.apply({tools:ctx.tools,systemPrompt:ctx.systemPrompt,effect:fn=>fn(),agents,subagents:{
      rootOf:agent=>agent,capacityOf:()=>({running:1,limit:10}),listDescendants:()=>[],
      resolveName:(agent,name)=>agent.id+':'+name,
      sendMessage:(_,target,content)=>{delivered.push([target,content[0].text]);return 'message'},
      interrupt:target=>delivered.push([target,'stop']),
    }})
    assert.equal((await invoke('A','list_agents',{})).agents.length,1)
    await invoke('A','send_message',{agent:'worker',message:'continue'})
    await invoke('B','interrupt_agent',{agent:'worker'})
    assert.deepEqual(delivered,[['A:worker','continue'],['B:worker','stop']])
    assert.equal(sent.length,4)
  } finally {remote.close();await fiber.dispose()}
})
