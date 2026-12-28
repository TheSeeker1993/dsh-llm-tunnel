import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { runSearchTool, testQuery } from './search-tool.js'

test('owner search probe executes one fixed root call without a session log or result disclosure', async () => {
  const agent = {}, signal = new AbortController().signal, calls = []
  const ctx = { get:name=>name==='tools' && ({ async execute(input) {
    calls.push(input)
    return {results:[{callId:'probe',result:{isError:false,value:'sensitive'}}]}
  } }) }
  assert.equal(await runSearchTool(ctx,agent,signal,'probe','ignored'), undefined)
  assert.deepEqual(calls, [{agent,signal,calls:[{type:'tool-call',id:'probe',name:'web_search',
    arguments:JSON.stringify({queries:[testQuery]})}]}])
  await assert.rejects(runSearchTool(ctx,agent,AbortSignal.abort(Error('sensitive')),'probe'), {message:'GPT_SEARCH_ABORTED'})
  await assert.rejects(runSearchTool(ctx,null,signal,'probe'), {code:'TOOL_UNAVAILABLE'})
  assert.equal(calls.length,1)
})

test('probe fails closed on malformed outcomes, denial, missing tool and mid-call cancellation; never retries', async () => {
  const agent = {}
  const success = {callId:'probe',result:{isError:false}}
  for (const results of [[],[success,success],[{...success,callId:'other'}],[{callId:'probe',result:{isError:true,error:'secret'}}],null]) {
    let runs = 0
    const ctx = {get:()=>({async execute(){ runs++; if (!results) throw Error('secret'); return {results} }})}
    await assert.rejects(runSearchTool(ctx,agent,new AbortController().signal,'probe'), {message:'GPT_SEARCH_TOOL_UNAVAILABLE'})
    assert.equal(runs,1)
  }
  const stop = new AbortController()
  const ctx = {get:()=>({async execute(){stop.abort(Error('secret'));return {results:[success]}}})}
  await assert.rejects(runSearchTool(ctx,agent,stop.signal,'probe'),{message:'GPT_SEARCH_ABORTED'})
})

// DSH_MODULES=<stand>/node_modules node --test remote/search-tool.test.js
if (process.env.DSH_MODULES) test('native DSH ToolsService → web_search → selected WebRuntime provider, respecting denial', async () => {
  const load = (name, entry='index')=>import(pathToFileURL(resolve(process.env.DSH_MODULES,'@deepseek-ai',name,`lib/${entry}.js`)))
  const {Context}=await load('cordis')
  const {ToolsService}=await load('dsh-tools')
  const {NativeToolRegistry}=await load('dsh-tools','pipeline')
  const {WebRuntime}=await load('dsh-web')
  const {applyWebSearchTool}=await load('dsh-tool-web')
  const ctx=new Context(), routed=[], seen=[]
  const route={provider:'llm-remote',model:'remote-'+'a'.repeat(64)}
  const agent={ctx,id:'synthetic',model:{current:()=>route},session:{requestContext:()=>route,append:()=>assert.fail('unexpected log')}}
  ctx.provide('agents',{list:()=>[agent],get:id=>id===agent.id?agent:undefined})
  ctx.provide('systemPrompt',{tools(){},section(){},getSectionOrder:()=>1})
  new ToolsService(ctx)
  ctx.tools.setRoot(new NativeToolRegistry())
  const web=new WebRuntime(ctx,{searchProvider:{get:()=>'synthetic'},fetchProvider:{get:()=>undefined}})
  web.registerSearchProvider({id:'synthetic',available:()=>true,async search(req){
    routed.push(req)
    return {sources:[{url:'https://example.org/'}],truncated:false}
  }})
  applyWebSearchTool(ctx,10,10,800,30000,()=>false)
  ctx.on('tools/execute',(exec,next)=>{seen.push([exec.agent===agent,exec.callId,exec.name,exec.arguments.queries]);return next()})
  await ctx.parallel('agent/created',{agent})
  const run=()=>runSearchTool(ctx,agent,AbortSignal.timeout(2000),'probe')
  assert.equal(await run(),undefined)
  assert.deepEqual(seen,[[true,'probe','web_search',[testQuery]]])
  assert.deepEqual(routed,[{query:testQuery,maxResults:10,llmProvider:'llm-remote'}])
  ctx.on('tools/pre-execute',()=>({kind:'deny',reason:'secret'}))
  await assert.rejects(run(),{code:'TOOL_UNAVAILABLE'})
  assert.equal(routed.length,1)
  assert.equal(seen.length,1)
})
