import test from 'node:test'
import assert from 'node:assert/strict'
import {preferences} from './defaults.js'
import {settingsRoute} from './index.js'

test('model, account route and effort only apply to new ordinary chats',async()=>{
  const selected=[], data=new Map(), table={get:k=>data.get(k),put:(k,v)=>data.set(k,v),delete:k=>data.delete(k)}
  const prefs=preferences({llm:{async resolveModelInfo(provider,id){return {provider,id,reasoning:{efforts:[{id:'persistent'}]}}}}},table)
  const choice={provider:'llm-remote',model:'remote-model',reasoningEffort:'persistent'}
  await prefs.save({...choice,extra:'drop'})
  assert.deepEqual(prefs.get(),choice)
  await assert.rejects(prefs.save({...choice,reasoningEffort:'unknown'}))
  const apply=(source='startup',extra={},seq=0)=>prefs.apply({source,agent:{session:{firstLiveSeq:seq,header:{isSeeded:false,...extra}},model:{select:m=>selected.push(m)}}})
  await apply('resume');await apply('startup',{origin:'subagent'});await apply('startup',{isSeeded:true});await apply('startup',{},2)
  assert.deepEqual(selected,[]);await apply();assert.deepEqual(selected,[choice])
  await prefs.save(null);await apply();assert.equal(selected.length,1)
})

test('status and reset API require owner nonce and valid slot; never mix up returned accounts',async()=>{
  const accountId='chatgpt:one', called=[]
  const bridge={status:()=>({state:'connected',features:['reset']}),async resets(id){called.push(id);return {accountId,availableCount:1}}}
  const route=settingsRoute({fiber:{}},{},bridge,{available:()=>true})
  const url='http://localhost/api/dsh-llm-remote'
  const {nonce}=await (await route.fetch(new Request(url))).json()
  const send=(id,key=nonce)=>route.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json','x-llm-remote':key},body:JSON.stringify({action:'resets',accountId:id})}))
  assert.equal((await send(accountId,'bad')).status,403)
  assert.equal((await send('provider:kimi')).status,409)
  assert.equal((await send('chatgpt:two')).status,409)
  assert.equal((await (await send(accountId)).json()).availableCount,1)
  assert.deepEqual(called,['chatgpt:two',accountId])
})
