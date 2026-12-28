import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {installSearch,searchId} from '../remote/search.js'
globalThis.fetch=()=>{throw Error('Network disabled')}
const root=process.argv[2] || (process.resourcesPath && resolve(process.resourcesPath,'app.asar/dsh/node_modules'))
if(!root) throw Error('Usage: node shared/dsh-web-smoke.mjs <isolated node_modules>')
const base=pathToFileURL(resolve(root,'@deepseek-ai')+'/')
const load=n=>import(new URL(n+'/lib/index.js',base))
const [{Context},w,tools]=await Promise.all(['cordis','dsh-web','dsh-tool-web'].map(load))
const ctx=new Context(),settings={}
const web=new w.WebRuntime(ctx,{searchProvider:{get:()=>settings.searchProvider},fetchProvider:{get:()=>settings.fetchProvider}})
const counters={searchAPI:0,official:0,fetchAPI:0,http:0,slot:0,aborted:0}
for (const [id,k] of [['deepseek-search-api','searchAPI'],['deepseek-official','official']]) web.registerSearchProvider({id,available:()=>true,search:async()=>{counters[k]++;throw Error()}})
for (const [id,k] of [['deepseek-fetch-api','fetchAPI'],['http','http']]) web.registerFetchProvider({id,available:()=>true,fetch:async()=>{counters[k]++;return {status:200}}})
const route={provider:'llm-remote',model:'remote-'+'1'.repeat(64)}
const agent={id:'a',session:{requestContext:()=>route,seq:0,snapshotEvents:()=>[]},model:{current:()=>route}}
const agents={list:()=>[],get:()=>agent},db=new Map();db.put=async(k,v)=>db.set(k,v)
const row={id:'chatgpt:A',provider:'chatgpt-session',models:[{id:route.model}],search:{binding:'a'.repeat(64)}}
const remote={epoch:()=>1,available:()=>true,cachedAccount:()=>row,agentRead:async()=>({rows:[row]})}
const bridge={status:()=>({features:['gpt-search-v1']}),async search(payload,signal,verify){
  verify();counters.slot++
  if(payload.query==='fail') throw Error('private')
  if(payload.query==='slow') await new Promise(resolve=>signal.addEventListener('abort',()=>{counters.aborted++;resolve()}))
  return {completed:true,sources:[{url:'https://example.org/'+payload.query}]}
}}
let injected,registry,revision=1
const forms={describe:()=>[{ns:'web',value:settings,revision}],async update(ns,patch,expected){
  assert.equal(ns,'web');assert.equal(expected,revision)
  assert.deepEqual(patch,{searchProvider:searchId,fetchProvider:'http'})
  Object.assign(settings,patch);revision++;ctx.emit('settings/document-updated','web',revision)
}}
const host={web,agents,get:k=>({web,agents,settings:forms})[k],
  on:ctx.on.bind(ctx),effect:ctx.effect.bind(ctx),inject:(_,f)=>{injected=f(host)},loader:{import:async()=>w},
  tools:{include:r=>{registry=r}},systemPrompt:{section(){},getSectionOrder(){return 1}}}
const home=installSearch(host,remote,bridge,db);await injected
assert.ok(web.listProviders().search.some(x=>x.id===searchId))
tools.applyWebSearchTool(host,10,10,800,30000,()=>true)
const definition=registry.get('web_search')
const run=queries=>{const exec={agent,name:'web_search',signal:AbortSignal.timeout(2000)};return ctx.waterfall('tools/execute',exec,()=>definition.execute({queries},exec))}
const fetchPage=()=>ctx.waterfall('tools/execute',{agent,name:'web_fetch',signal:AbortSignal.timeout(2000)},()=>web.fetch({url:'https://example.org/'}))
await assert.rejects(run(['automatic']),/OFF/)
await assert.rejects(fetchPage(),/HTTP_REQUIRED/)
settings.searchProvider='deepseek-search-api';settings.fetchProvider='deepseek-fetch-api'
await assert.rejects(run(['paid']),/OFF/)
await assert.rejects(fetchPage(),/HTTP_REQUIRED/)
await assert.rejects(home.save({enabled:true,revision:'initial'}),/NOT_PINNED/)
await assert.rejects(home.save({enabled:true,revision:'initial',pinWeb:true,webRevision:0}),/INVALID/)
assert.equal(revision,1)
const saved=await home.save({enabled:true,revision:'initial',pinWeb:true,webRevision:1})
assert.equal(saved.selected,searchId);assert.equal(saved.fetch,'http')
for (const value of [undefined,'deepseek-official','deepseek-search-api','model-aware-search']) {
  settings.searchProvider=value
  await assert.rejects(run(['unpin']),/NOT_PINNED/)
}
settings.searchProvider=searchId
const out=await run(['one','one','two']);assert.equal(out.sources.length,2)
await fetchPage()
await assert.rejects(run(['fail','slow']),/FAILED/)
await assert.rejects(run(Array(11).fill('one')))
await home.save({...home.snapshot(),enabled:false});await assert.rejects(run(['blocked']),/OFF/)
assert.equal(settings.searchProvider,searchId);assert.equal(settings.fetchProvider,'http')
delete settings.searchProvider;await assert.rejects(run(['blocked again']),/OFF/)
assert.deepEqual(counters,{searchAPI:0,official:0,fetchAPI:0,http:1,slot:4,aborted:1})
console.log('Native DSH WebRuntime + tool, mock providers only:',counters)
