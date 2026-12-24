import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogFor, childKey, provider } from './adapter.js'
import { chooseProfile } from './profiles.js'

const sol = 'gpt-6.2-sol', astra = 'gpt-6.3-astra', terra = 'gpt-6.1-terra'
const standard = ['low', 'medium', 'high', 'xhigh']
const premium = ['persistent', 'ultra', 'max', 'pro']
const model = (id, efforts = [...standard, ...premium]) => ({
  id, name: id, reasoning: { efforts: efforts.map(id => ({ id, name:id })), defaultEffort:'persistent' },
})
function rows(...models) {
  return catalogFor('100.64.1.1', ['one','two'].map(id => ({
    id:`chatgpt:${id}`, provider:'chatgpt-session', label:'Same display label', models,
  }))).rows
}
const key = (row, id) => row.models.find(m => m.originalId === id).id
const pair = (row, id) => ({ provider, model:key(row,id) })
const expected = (row, id, reasoningEffort) => ({ ...pair(row,id), reasoningEffort })

test('all profiles pin the parent account and default to Sol high; diagnostics choose Astra high', () => {
  const accounts = rows(model('gpt-6-astra'), model('gpt-6.1-sol'), model(sol), model(astra))
  for (const row of accounts) {
    for (const profile of standard) {
      assert.deepEqual(chooseProfile(row,key(row,astra),profile),expected(row,sol,profile))
    }
    assert.deepEqual(chooseProfile(row,key(row,astra)),expected(row,sol,'high'))
    assert.deepEqual(chooseProfile(row,key(row,sol),'diagnostic'),expected(row,astra,'high'))
  }
})

test('a stale, aliased or other-account parent never starts a route', () => {
  const [a,b] = rows(model(astra), model(sol))
  for (const parent of [undefined, 'old', key(b,astra), childKey(key(a,astra),'high')]) {
    assert.equal(chooseProfile(a,parent,'high',[pair(a,sol)]),undefined)
  }
  assert.equal(chooseProfile({...a,provider:'other'},key(a,astra)),undefined)
})

test('allowlist matches exact provider, account, model and context, except implicit parent inheritance', () => {
  const variant = sol+'--ctx-872k'
  const [a,b] = rows(model(astra),model(sol),model(variant))
  const parent = key(a,astra)
  for (const allowed of [[],[pair(b,sol)],[{provider:'other',model:key(a,sol)}],[{provider,model:childKey(key(a,sol),'high')}]]) {
    assert.deepEqual(chooseProfile(a,parent,'low',allowed),expected(a,astra,'low'))
  }
  assert.deepEqual(chooseProfile(a,parent,'medium',[pair(a,variant)]),expected(a,astra,'medium'))
  assert.equal(chooseProfile(a,parent,{model:sol,effort:'medium'},[pair(a,variant)]),undefined)
  assert.deepEqual(chooseProfile(a,parent,'medium',[pair(a,sol)]),expected(a,sol,'medium'))
  assert.equal(chooseProfile(a,parent,'low',null),undefined)
})

test('only the base model is eligible, including when a parent uses the same model with an override', () => {
  const variant = sol+'--ctx-872k', smaller = sol+'--ctx-272k'
  const [row] = rows(model(variant),model(smaller),model(sol),model(astra))
  assert.deepEqual(chooseProfile(row,key(row,variant)),expected(row,sol,'high'))
  assert.deepEqual(chooseProfile(row,key(row,smaller)),expected(row,sol,'high'))
  assert.deepEqual(chooseProfile(row,key(row,astra)),expected(row,sol,'high'))
  assert.deepEqual(chooseProfile(row,key(row,astra),'high',[pair(row,variant),pair(row,smaller)]),expected(row,astra,'high'))
})

test('never raises effort or relies on a hidden, unknown or expensive default', () => {
  const [row] = rows(model(terra,['low']),model(sol,['xhigh','medium',...premium]))
  const parent = key(row,terra)
  assert.deepEqual(chooseProfile(row,parent),expected(row,sol,'medium'))
  assert.deepEqual(chooseProfile(row,parent,'low'),expected(row,terra,'low'))
  row.models[1].reasoning.efforts.find(e => e.id==='medium').hidden = true
  assert.deepEqual(chooseProfile(row,parent,'high'),expected(row,terra,'low'))
  for (const invalid of [...premium,'none','off','minimal','unknown',null]) {
    assert.equal(chooseProfile(row,parent,invalid),undefined)
  }
})

test('reject unsafe fallback, missing metadata and lookalike names; never mutate frozen catalog', () => {
  const [row] = rows(model(astra,premium),model(sol,['xhigh']),{id:terra,name:'no metadata'},
    {...model(sol+'-pro'),name:'GPT-6.2 Sol'},model('gpt-6.3-astra--ctx-9999k'))
  Object.freeze(row.models)
  for (const parent of row.models) {
    const own=parent.originalId===sol+'-pro' ? expected(row,parent.originalId,'high') : undefined
    assert.deepEqual(chooseProfile(row,parent.id,'high'),own)
  }
  const [fallback] = rows(model(terra),model('gpt-6.1-sol'))
  assert.deepEqual(chooseProfile(fallback,key(fallback,terra)),expected(fallback,'gpt-6.1-sol','high'))
})
