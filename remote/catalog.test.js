import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createProviders } from '../gateway/providers.js'
import { withImages } from '../gateway/transient-images.js'
import { packAttachments, unpackAttachments } from '../shared/attachments.mjs'
import { catalogFor, createRemote, provider } from './adapter.js'

const peer='100.64.0.1'
const chat='chatgpt-session'
const model={id:'gpt-6.3-astra',name:'Astra',context:{contextWindow:272000},defaultMaxTokens:4096,
  reasoning:{efforts:[{id:'low',name:'Low'}],defaultEffort:'low'}}
const account={id:'chatgpt:a',provider:chat,label:'A',models:[model]}

test('ambiguous disconnect stays non-retryable before and after the first token',async()=>{
  let calls=0
  const bridge={status:()=>({state:'connected'}),catalog:async()=>[account],close(){},
    async *stream(){
      if (++calls===2) yield {type:'text-delta',text:'partial',index:0}
      throw Object.assign(Error('private'),{code:'REMOTE_UNCERTAIN'})
    }}
  const remote=createRemote(class {},bridge,peer,()=>{})
  const [route]=await remote.adapter.listModels()
  for (const expected of [1,2]) {
    const chunks=await Array.fromAsync(remote.adapter.stream({provider,model:route.id,messages:[]}))
    assert.equal(chunks.length,expected)
    assert.equal(chunks.at(-1).reason.failure.code,'REMOTE_UNCERTAIN')
    assert.doesNotMatch(JSON.stringify(chunks),/private/)
    assert.equal(calls,expected)
  }
  remote.close()
})

test('refresh publishes modality and output defaults, and revoked efforts fail before dispatch',async()=>{
  let updates=0, calls=0, current=model
  const bridge={status:()=>({state:'connected'}),catalog:async()=>[{...account,models:[current]}],
    async *stream(){calls++},close(){}}
  const remote=createRemote(class {},bridge,peer,()=>updates++)
  const [first]=await remote.adapter.listModels()
  assert.equal(first.defaultMaxTokens,4096)
  current={...model,inputModalities:['text','image']}
  await remote.read(undefined,true)
  current={...current,defaultMaxTokens:1024,systemPromptUpdate:'in-history'}
  await remote.read(undefined,true)
  assert.equal(updates,3)
  const info=await remote.adapter.resolveModel(provider,first.id)
  assert.equal(info.defaultMaxTokens,1024)
  assert.equal(info.systemPromptUpdate,'in-history')
  const result=await Array.fromAsync(remote.adapter.stream({provider,model:first.id,messages:[],reasoningEffort:'max'}))
  assert.equal(result[0].reason.failure.code,'REMOTE_ROUTE')
  assert.equal(calls,0)
  for (const defaultMaxTokens of [0,-1,'1',null,Infinity]) {
    assert.throws(()=>catalogFor(peer,[{...account,models:[{...model,defaultMaxTokens}]}]),/output cap/)
  }
  remote.close()
})

// Optional DSH Desktop integration: ELECTRON_RUN_AS_NODE=1, DSH_INSTALL_DIR
// from the running 0.4 host, LLM_TUNNEL_MA_DIR pointing to the v0.5.22 checkout.
// Only static pi-ai model data are used. No auth, login, config or provider I/O.
if (process.env.LLM_TUNNEL_MA_DIR) test('installed Codex catalog + Multi-Account + two DSH LLM runtimes + auxiliary policy',async t=>{
  const root=process.env.DSH_INSTALL_DIR, req=createRequire(join(root,'package.json'))
  const {Context}=req('@deepseek-ai/cordis')
  const {LlmRuntime,LlmAdapter,resolveRetryPolicy}=req('@deepseek-ai/dsh-llm')
  const {PiAiAdapter}=req('@deepseek-ai/dsh-llm-pi-ai')
  const {AuxiliaryModel}=req('@deepseek-ai/dsh-auxiliary-model')
  const {openaiCodexProvider}=req(join(root,'../../@earendil-works/pi-ai/dist/providers/openai-codex.js'))
  const {createRoutingAdapter,commonProfiles,MODEL_IDS}=await import(pathToFileURL(join(process.env.LLM_TUNNEL_MA_DIR,'multi/routing.js')))
  const profiles=commonProfiles(openaiCodexProvider(),resolveRetryPolicy)
  const metadataAdapter=new PiAiAdapter({profiles:()=>profiles,auth:{credentials:{read:async()=>undefined,list:async()=>[]},
    authContext:{env:async()=>undefined,fileExists:async()=>false}},resolveApiKey:async()=>undefined})
  const work=new Context(), home=new Context()
  const llm=new LlmRuntime(work), client=new LlmRuntime(home)
  const adapter=createRoutingAdapter({LlmAdapter,metadataAdapter,makeAccountAdapter:()=>assert.fail('provider dispatch')},{})
  llm.registerAdapter([chat],adapter)
  const levels=['low','medium','high','xhigh','max','ultra','persistent']
  const connection={createSharedFetchHandler:()=>({async fetch(request){
    const url=new URL(request.url)
    if(url.pathname.endsWith('accounts'))return Response.json({accounts:['a','b'].map(id=>({id,label:id,configured:true}))})
    if(url.pathname.endsWith('quota'))return Response.json({})
    assert.equal(url.pathname,'/api/chatgpt-catalog-report')
    const full=url.searchParams.get('accountId')==='a'
    return Response.json({models:MODEL_IDS.map(id=>({id,registration:'known',visibility:'list',maxContextWindow:full?872000:500000,
      reasoningLevels:full?levels:levels.slice(0,4)}))})
  }})}
  const gateway=createProviders({llm,connection}), requests=[]
  const remote=createRemote(LlmAdapter,{status:()=>({state:'connected'}),catalog:gateway.catalog,close(){},
    async *stream(id,options){requests.push({id,options});yield {type:'finish',reason:{kind:'stop'}}}},peer,()=>{})
  client.registerAdapter([provider],remote.adapter)
  const {rows:[a,b]}=await remote.read()
  assert.ok(a.models.length>=33)
  for (const item of a.models) {
    const info=await client.resolveModelInfo(provider,item.id)
    const source=await llm.resolveModelInfo(chat,item.originalId)
    assert.deepEqual(info.context,source.context)
    assert.deepEqual(info.inputModalities,source.inputModalities)
    assert.deepEqual(info.reasoning?.efforts.map(e=>e.id),source.reasoning?.efforts.map(e=>e.id))
    assert.equal(info.defaultMaxTokens,source.defaultMaxTokens)
  }
  assert.ok(!b.models.some(m=>m.originalId.endsWith('--ctx-872k')))
  const target=(row,id)=>({provider,model:row.models.find(m=>m.originalId===id).id})
  const primary=target(a,'gpt-6.3-astra--ctx-872k'), secondary=target(b,'gpt-6.2-sol')
  assert.deepEqual((await client.resolveModelInfo(provider,primary.model)).reasoning.efforts.map(e=>e.id),levels)
  const aux=new AuxiliaryModel(home,{model:{get:()=>secondary},reasoningEffort:{get:()=>undefined},candidates:[]})
  for (const [purpose,choice,expected] of [['session-title','primary',primary],['timeline-report','auxiliary',secondary],['translation',primary,primary],['auto-review','primary',primary]]) {
    const slot=AuxiliaryModel.bindSlot(home,{id:purpose,label:purpose,defaultModel:'auxiliary',defaultEffort:'lowest'})
    aux.registerPreference(purpose,()=>({model:choice}))
    const selection=await slot.resolve(primary)
    assert.deepEqual(selection.route,expected)
    const call=await client.prepareCall({...selection.route,maxTokens:400},undefined,selection.configure)
    await Array.fromAsync(call.stream({...call.config,purpose,messages:[],...(purpose!=='translation'&&{sessionId:'home'})}))
    const request=requests.at(-1)
    assert.equal(request.id,expected===primary?a.id:b.id)
    assert.equal(request.options.purpose,purpose)
    assert.equal(request.options.maxTokens,400)
    assert.equal(request.options.reasoningEffort,'low')
  }
  assert.equal(requests.length,4)
  await t.test('native attachment store and request encoder isolate repeated large screenshots',async()=>{
    const api=req('@deepseek-ai/dsh-attachment-local'), sharp=req('sharp')
    const scratch=await mkdtemp(join(tmpdir(),'llm-tunnel-native-'))
    try {
      const source=new api.LocalAttachmentStore(home,{dshHome:join(scratch,'home')})
      const destination=new api.LocalAttachmentStore(work,{dshHome:join(scratch,'work')})
      const data=await sharp({create:{width:3840,height:2160,channels:3,background:'#345678'}}).png().toBuffer()
      const [attachment]=await source.saveImages([{data,name:'screen.png',mediaType:'image/png'}])
      const messages=['user','tool'].map(role=>({role,content:[{type:'image',attachment}]}))
      const signal=new AbortController().signal
      const packed=await packAttachments({attachments:source},messages,signal)
      assert.equal(packed.attachments.length,2)
      const cache=join(scratch,'cache')
      await withImages({attachments:destination,loader:{import:async()=>api}},signal,async ctx=>{
        const received=await unpackAttachments(ctx,packed.messages,packed.attachments,signal)
        for(const message of received) {
          const ref=message.content[0].attachment
          const target=adapter.imageRequestTarget(chat,'gpt-6.3-astra',ref)
          const encoded=await work.attachments.readImageRequest(ref,target,signal)
          assert.ok(encoded.data.length>0 && encoded.data.length<=target.maxImageBytes)
          assert.equal(work.attachments.imageHostPath(ref),undefined)
        }
      },cache)
      assert.deepEqual(await readdir(cache),[])
      await assert.rejects(readdir(destination.root),{code:'ENOENT'})
    } finally { await rm(scratch,{recursive:true,force:true}) }
  })
  remote.close()
})
