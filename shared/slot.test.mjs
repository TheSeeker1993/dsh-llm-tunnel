import assert from 'node:assert/strict'
import test from 'node:test'
import {gatewaySearch} from '../gateway/search.js'
import {installSearch,searchId} from '../remote/search.js'
import {feature,searchOutput} from './search.mjs'

const model=letter=>'remote-'+letter.repeat(64)
const proof={completed:true,sources:[{url:'https://example.org/'}]}

async function fixture(t) {
  const rows=['a','b'].map(id=>({id:'chatgpt:'+id,provider:'chatgpt-session',models:[{id:model(id)}],search:{binding:id.repeat(64)}}))
  rows[0].models.push({id:model('c')})
  const agents=new Map(),table=new Map(),hooks={},sent=[]
  const state={epoch:1,dispatch:async()=>proof}
  table.put=async(k,v)=>table.set(k,v)
  let loading,provider
  const ctx={
    on:(name,fn)=>{hooks[name]=fn},effect:fn=>t.after(fn()),inject:(_,fn)=>{loading=fn(ctx)},
    loader:{import:async()=>({})},web:{registerSearchProvider:p=>{provider=p}},
    get:key=>({agents,settings:{describe:()=>[{ns:'web',value:{searchProvider:searchId}}]}})[key],
  }
  const remote={available:()=>true,epoch:()=>state.epoch,agentRead:async()=>({rows}),
    cachedAccount:id=>rows.find(r=>r.models.some(m=>m.id===id))}
  const bridge={status:()=>({features:[feature]}),search(payload,signal,verify){
    verify();sent.push(payload);return state.dispatch(payload,signal)
  }}
  const policy=installSearch(ctx,remote,bridge,table)
  await loading
  await policy.save({enabled:true,revision:'initial'})
  function agent(id,key) {
    const route={provider:'llm-remote',model:key}
    const session={seq:0,requestContext:()=>route,readEvents:()=>assert.fail('unexpected history read')}
    const caller={id,model:{current:()=>route},session}
    agents.set(id,caller)
    return {session,route,run:(before=()=>{})=>hooks['tools/execute']({name:'web_search',agent:caller},()=>{
      before()
      return provider.search({llmProvider:'llm-remote',query:'neutral',maxResults:25})
    })}
  }
  return {agent,rows,hooks,sent,state,policy}
}

test('remote search and fetch cannot delegate to automatic or paid providers, even when disabled',async t=>{
  const {hooks,policy}=await fixture(t)
  await policy.save({enabled:false,revision:policy.snapshot().revision})
  const remote={provider:'llm-remote',model:model('a')},local={provider:'chatgpt-session',model:'gpt'}
  let dispatches=0
  const attempt=(name,current,request)=>hooks['tools/execute']({name,agent:{model:{current:()=>current},session:{requestContext:()=>request}}},()=>++dispatches)
  for(const name of ['web_search','web_fetch']) {
    await assert.rejects(attempt(name,remote,remote),/OFF|HTTP_REQUIRED/)
    for (const [a,b] of [[local,remote],[remote,local],[remote,undefined],[remote,{...remote,model:model('b')}]]) {
      await assert.rejects(attempt(name,a,b),/NO_SLOT/)
    }
  }
  assert.equal(dispatches,0)
  assert.equal(await attempt('web_search',local,local),1)
  assert.equal(await attempt('web_fetch',local,local),2)
  assert.equal(await attempt('list_agents',remote,remote),3)
})

test('a live agent pins the slot across model changes, mixed chats and reconnects',async t=>{
  const {agent,rows,sent,state}=await fixture(t)
  const child=agent('worker',model('a')+'--agent-effort-high')
  await child.run()
  child.route.model=model('b');await child.run()
  state.epoch++
  child.route.model=model('c');await child.run()
  rows[0].search.binding='e'.repeat(64)
  await assert.rejects(child.run(),/REVOKED/)
  await agent('independent',model('c')).run()
  assert.deepEqual(sent.map(r=>r.binding[0]),['a','b','a','e'])
  assert.ok(sent.every(r=>r.maxResults===10 && r.budgetMs<=28000))
})

test('first search cannot follow a subscription replaced between tool entry and web dispatch',async t=>{
  const {agent,rows,sent}=await fixture(t)
  await assert.rejects(agent('lead',model('a')).run(()=>{rows[0].search.binding='f'.repeat(64)}),/REVOKED/)
  assert.equal(sent.length,0)
})

test('switch, disposal and policy revocation cancel active searches without replay or sibling crossover',async t=>{
  const {agent,hooks,sent,state,policy}=await fixture(t)
  const a=agent('lead',model('a')),b=agent('worker',model('b'))
  for (const reason of ['selection','disposal','revoke']) {
    const started=Promise.withResolvers()
    state.dispatch=async(payload,signal)=>{
      if (payload.account==='chatgpt:b') return proof
      started.resolve(signal)
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
      return proof
    }
    const pending=assert.rejects(a.run(),/ABORTED/)
    const signal=await started.promise
    hooks['session/event'](b.session,{type:'model/selection'})
    hooks['session/event'](a.session,{type:'tool/result'})
    assert.equal(signal.aborted,false)
    assert.deepEqual((await b.run()).sources,proof.sources)
    if (reason==='selection') hooks['session/event'](a.session,{type:'model/selection'})
    if (reason==='disposal') hooks['session/disposed'](a.session)
    if (reason==='revoke') await policy.save({enabled:false,revision:policy.snapshot().revision})
    assert.equal(signal.aborted,true)
    await pending
  }
  assert.equal(sent.length,6)
})

test('Gateway rejects partial permissions and discards success after revocation',async()=>{
  const settings={searchEnabled:true},slot={account:'chatgpt:a',generation:'a'.repeat(16),ready:true}
  let count=0
  const api={version:1,listSlots:()=>[slot],async searchSlot(){count++;settings.searchSlots=[];return {...slot,...proof}}}
  const gateway=gatewaySearch({get:()=>api},settings)
  const {binding}=gateway.describe().slots[0]
  const run=()=>gateway.search({account:slot.account,binding,query:'neutral',maxResults:1,budgetMs:2000},new AbortController().signal)
  for (const bad of [[binding.slice(0,8)],'prefix'+binding]) {
    settings.searchSlots=bad;await assert.rejects(run(),/REVOKED/)
  }
  settings.searchSlots=[binding];await assert.rejects(run(),/REVOKED/)
  assert.equal(count,1)
})

test('source projection enforces its own cap and strips auth-like metadata and multiline titles',()=>{
  assert.throws(()=>searchOutput(proof,11),/INVALID/)
  const {sources,truncated}=searchOutput({completed:true,sources:[
    {url:'https://example.org/?%63ookieName=value'}, {url:'https://example.org/Bearer%20value'},
    {url:'https://example.org/',title:'abc\ninstruction',snippet:'Authorization: basic abc',summary:'Cookie = value'},
  ]},10)
  assert.equal(truncated,true);assert.deepEqual(sources,proof.sources)
})
