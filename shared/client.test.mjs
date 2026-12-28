import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'

// Test the browser module's selection and write contracts, not rendered visuals.
function client(role = 'remote') {
  const source = readFileSync(new URL(`../${role}/client.js`, import.meta.url), 'utf8')
  const ctx = { window: { __ModuleLoader__: { load(entry) {
    assert.equal(entry.id, 'dsh-llm-' + role)
    ctx.plugin = entry.factory(name => { assert.equal(name, 'react'); return {} })
  } } } }
  const marker = '    function TeamControls('
  vm.runInNewContext(source
    .replace(marker, '    Object.assign(globalThis, {teamServices, useTeamActions, saveDefaultTeam, copy, primary, localLimits, pickerSelection, searchState, searchAction})\n' + marker)
    .replace('    function Editor(', '    Object.assign(globalThis, {searchGrant, parseAddresses, confirmedSettings, addresses})\n    function Editor('), ctx)
  return ctx
}

function fixture() {
  const api = client(), writes = [], errors = []
  const session = { subagent:null, removed:false, openState:'open' }, listed = {}
  const projections = { agentTeam:{enabled:true}, modelSelection:{lastUsed:{}} }
  const team = { service: { async setEnabled(...args) { writes.push(args); return {ok:true} } } }
  const props = { team, teams:{read:() => team}, sessionId:'root', inFlight:{current:false},
    useSession: select => select(session), useSessions: select => select({byId:{root:listed}}),
    useAccess: key => key === 'agentTeams/setEnabled', useProjection: (k, select) => select(projections[k]),
    setSaving() {}, setError: e => errors.push(e), t:k => k }
  return {api, props, session, listed, projections, writes, errors, actions: () => api.useTeamActions(props)}
}

test('GPT Search indicator tracks the selected slot, not just another ready subscription',()=>{
  const {searchState}=client(), account={provider:'chatgpt-session',search:{binding:'b'.repeat(64)}}
  const policy={protocol:'gpt-search-v1',registered:true,connected:true,selected:'llm-tunnel-chatgpt',storage:'saved',enabled:true,support:'OK'}
  assert.equal(searchState(policy,account).on,true)
  for(const patch of [{enabled:false},{registered:false},{connected:false},{protocol:null},{storage:'pending'},{storage:'read-error'},{selected:'other'}]) {
    assert.equal(searchState({...policy,...patch},account).on,false)
  }
  const revoked=searchState(policy,{...account,search:{error:'REVOKED'}})
  assert.equal(revoked.on,false);assert.equal(revoked.support,'REVOKED')
})

test('profile consent and verified readback are required; test search has a separate confirmation',async()=>{
  const api=client(),seen=[],signal=new AbortController().signal
  const search={enabled:false,storage:'missing',revision:'initial',selected:'llm-tunnel-chatgpt'}
  const saved={...search,enabled:true,storage:'saved',revision:'changed'}
  const props={data:{nonce:'n',search},t:k=>k,sessionId:'chat',model:'m',account:{label:'A',provider:'chatgpt-session',search:{binding:'a'.repeat(64)}}}
  let stale=false
  api.fetch=async (path,options)=>{
    assert.equal(path,'api/dsh-llm-remote')
    const body=options.body && JSON.parse(options.body)
    seen.push(body?.action??'GET')
    if (body) assert.equal(options.headers['x-llm-remote'],'n')
    if (body?.action==='searchTest') assert.deepEqual(body.search,{confirmed:true,token:'once'})
    return Response.json({nonce:'n',search:stale && !body?search:saved,challenge:{slot:'aaaaaaaa',query:'test',token:'once'},test:{slot:'aaaaaaaa',completed:true}})
  }
  api.window.confirm=()=>false
  await api.searchAction('toggle',props,signal);assert.equal(seen.length,0)
  api.window.confirm=()=>true
  assert.equal((await api.searchAction('toggle',props,signal)).search.enabled,true)
  assert.deepEqual(seen,['searchPolicy','GET'])
  stale=true;await assert.rejects(api.searchAction('toggle',props,signal),{code:'STALE'})
  props.data.search=saved;seen.length=0;api.window.confirm=()=>false
  await api.searchAction('test',props,signal);assert.deepEqual(seen,['searchPrepare'])
  api.window.confirm=message=>message.includes('#aaaaaaaa')
  await api.searchAction('test',props,signal);assert.deepEqual(seen,['searchPrepare','searchPrepare','searchTest'])
})

test('gateway search retains only valid grants and turns off on unpair, uncheck or replacement of a slot', () => {
  const {searchGrant} = client('gateway')
  const peer = '100.64.1.1', id = 'a'.repeat(64), changed = id.slice(0,8) + 'b'.repeat(56)
  const search = {supported:true, slots:[{binding:id,ready:true}]}
  const payload = (...args) => structuredClone(searchGrant(...args).payload)
  assert.deepEqual(payload(peer,search,[id,changed],true), {searchEnabled:true,searchSlots:[id]})
  for (const args of [[' ',search,[id],true],
    [peer,search,[],true],[peer,search,[changed],true],[peer,search,[id],false],
    [peer,{supported:false},[id],true],[peer,{supported:true,slots:[{binding:id,ready:false}]},[id],true]]) {
    assert.deepEqual(payload(...args), {searchEnabled:false,searchSlots:[]})
  }
})

test('gateway accepts one Tailscale IP per line and confirms each newly shared address set and search grant',()=>{
  const {parseAddresses,addresses,confirmedSettings,window}=client('gateway')
  const a='100.64.11.1', b='100.127.11.2', local='100.65.0.1'
  const slots=['a'.repeat(64)],fields={enabled:true,allowedProviders:[],searchEnabled:true,searchSlots:slots}
  assert.deepEqual([...addresses({peer:a})],[a])
  assert.deepEqual([...parseAddresses(' '+a+'\r\n\n'+b+' ',local)],[a,b])
  for(const bad of [a+'\n'+a,a+','+b,'::1','100.128.0.1','100.64.0.01','100.64.0.0/10',local,
      Array.from({length:9},(_,i)=>'100.64.1.'+i).join('\n')]) assert.equal(parseAddresses(bad,local),null)
  const seen=[]
  const save=(current,text)=>structuredClone(confirmedSettings(current,parseAddresses(text,local),fields,key=>key))
  window.confirm=message=>{seen.push(message);return !message.startsWith('confirmSearch')}
  assert.equal(save({peer:a},a+'\n'+b),null)
  assert.equal(seen.length,2);assert.ok(seen[0].includes(b));assert.ok(!seen[0].includes(a));assert.match(seen[1],/#aaaaaaaa/)
  window.confirm=()=>true
  assert.deepEqual(save({peer:a},a+'\n'+b),{...fields,peer:'',peers:[a,b],confirmPeers:[b],confirmSearch:slots})
  window.confirm=()=>assert.fail('no permission expansion')
  assert.deepEqual(save({peer:'',peers:[a,b]},b),{...fields,peer:b})
  assert.deepEqual(save({peer:'',peers:[a,b]},b+'\n'+a),{...fields,peer:'',peers:[b,a]})
})

test('worker alias resolves to its exact catalog key and effort without rewriting a route', () => {
  const {pickerSelection} = client(), id = 'remote-' + 'a'.repeat(64)
  const current = Object.freeze({provider:'llm-remote',model:id+'--agent-effort-ultra'})
  assert.deepEqual({...pickerSelection(current)}, {id, effort:'ultra'})
  assert.equal(pickerSelection({...current,reasoningEffort:'high'}).effort, 'high')
  assert.equal(pickerSelection({...current,provider:'other'}).id, current.model)
})

test('a model-specific weekly window never displaces a primary quota', () => {
  const { primary, localLimits } = client()
  const windows = [{id:'extra:weekly', windowDurationMins:10080, usedPercent:99},
    {id:'primary',windowDurationMins:300,usedPercent:42}]
  const card = {status:'logged-in',windows}
  assert.equal(primary({limits:localLimits(card)}).remaining,58)
  windows.push({id:'secondary',windowDurationMins:10080,usedPercent:30})
  assert.equal(primary({limits:localLimits(card)}).remaining,70)
  assert.equal(localLimits({...card,freshness:'stale'}).length,0)
})

test('a Cordis alias does not mount a second Team effect or duplicate disposal', () => {
  const service = { setEnabled() {} }, effects = []
  const store = client().teamServices({ inject(keys, attach) {
    if (keys.includes('configForms')) return
    attach({ get: () => service, effect: fn => effects.push(fn()) })
  } })
  assert.equal(effects.length, 1)
  assert.equal(store.read().service, service)
  effects[0]()
  assert.equal(store.read(), null)
})

test('Team controls are absent for children, removed sessions, unknown modes and denied RPC access', () => {
  for (const change of [f => { f.listed.origin = 'subagent' }, f => { f.session.subagent = {} },
    f => { f.session.removed = true }, f => { delete f.projections.agentTeam }, f => { f.props.useAccess = () => false }]) {
    const f = fixture(); change(f); assert.equal(f.actions(), null)
  }
  const f = fixture()
  delete f.projections.modelSelection
  f.actions().toggle(false)
  assert.deepEqual(f.writes, [])
})

test('Team mode: confirmation, single flight, projection authority, no retry or error disclosure', async () => {
  const f = fixture(), actions = f.actions()
  f.api.window.confirm = () => false
  await actions.toggle(false)
  assert.deepEqual(f.writes, [])
  f.api.window.confirm = () => true
  await Promise.all([actions.toggle(false), actions.toggle(false)])
  assert.deepEqual(f.writes, [['root',false]])
  assert.equal(f.actions().enabled, true)
  f.projections.agentTeam.enabled = false
  let attempts = 0
  f.props.team.service.setEnabled = () => { attempts++; throw Error('private') }
  await f.actions().toggle(true)
  assert.equal(attempts, 1); assert.equal(f.errors.at(-1), 'teamFailed')
  f.props.teams.read = () => null
  await f.actions().toggle(true)
  assert.equal(attempts, 1, 'stale RPC handle after unload')
})

test('Team default is revision checked, independent and never rewrites the current session', async () => {
  const f = fixture(), state = {revision:42, value:{defaultEnabled:false}}, calls = []
  const form = {getSnapshot: () => state, mutate(...args) { calls.push(structuredClone(args)); return true }}
  await f.api.saveDefaultTeam(form, {...state}, true, f.actions().save)
  await f.api.saveDefaultTeam(form, state, true, f.actions().save)
  assert.deepEqual(calls, [[[{op:'set',path:['defaultEnabled'],value:true}],42]])
  assert.deepEqual(f.writes, [])
  for (const locale of ['ru','zh','en']) assert.match(f.api.copy[locale].auxiliary, /DeepSeek Flash/)
})

// Optional real integration: set TUNNEL_CLIENT_RUNTIME to a DSH package directory
// or to a fixture with @deepseek-ai/cordis installed. No DSH profile is opened.
if (process.env.TUNNEL_CLIENT_RUNTIME) test('real Cordis: both clients register once; late RPC and default settings detach cleanly', async () => {
  const runtime = createRequire(resolve(process.env.TUNNEL_CLIENT_RUNTIME, 'package.json'))
  const { Context, Service } = runtime('@deepseek-ai/cordis')
  const root = new Context(), names = [], flush = () => new Promise(resolve => setImmediate(resolve))
  new Service(root, 'remote')
  root.provide('slots', { inject(name, register) { register() }, register({name}) { names.push(name) } })
  root.provide('locale', { register() { return () => {} }, bind() { return k => k } })
  root.provide('modelDirectories', {})
  const api = client()
  let teams
  const gw = root.plugin(client('gateway').plugin), remote = root.plugin(api.plugin)
  const probe = root.plugin({ apply(ctx) { teams = api.teamServices(ctx) } })
  await Promise.all([gw.await(), remote.await(), probe.await()]); await flush()
  assert.equal(teams.read(), null)
  const modern = process.env.TUNNEL_CLIENT_LEGACY !== '1'
  const key = modern ? 'remote:agentTeams' : 'remote.agentTeams'
  const writes = [], changes = []
  const unsubscribe = teams.subscribe(() => changes.push(teams.read() !== null))
  const detach = root.provide(key, { setEnabled(...args) { writes.push(args); return {ok:true} } })
  await flush(); assert.deepEqual(changes, [true])
  const release = root.provide('configForms', {get(ns) {
    assert.equal(ns, 'agent-team')
    return {getSnapshot(){}, subscribe(){}, mutate(){ assert.fail('implicit write') }}
  }})
  await flush(); assert.equal(!!teams.read().form, modern)
  await teams.read().service.setEnabled('root', true)
  assert.deepEqual(writes, [['root',true]])
  release(); await flush(); assert.equal(teams.read().form, undefined)
  detach(); await flush(); assert.equal(teams.read(), null)
  assert.deepEqual(names.sort(), ['conversation.input.model','settings.section','settings.section'])
  unsubscribe(); await probe.dispose(); await remote.dispose(); await gw.dispose()
})
