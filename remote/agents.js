import { createHash } from 'node:crypto'
import { childKey, provider } from './adapter.js'
import { chatRouting } from './routing.js'

const empty=()=>({defaultModel:null,allowed:[]})
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const pair=r=>({provider:r.provider,model:r.model})
const includes=(list,r)=>list.some(item=>item.provider===r.provider && item.model===r.model)
const fail=()=>{throw Error('Stale or invalid subagent settings')}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const nativeDefault=r=>({provider,model:childKey(r.model,r.reasoningEffort)})

// Retain the previous native values, including disabled allowlists, without
// ever exposing unrelated settings or local provider identifiers in the API.
function native(config={}) {
  return {enabled:config.enabled,allowedModels:config.allowedModels?.map(pair),defaultModel:config.defaultModel ? pair(config.defaultModel) : undefined}
}
function merge(base,policy) {
  const result={...base}
  if (policy.defaultModel) result.defaultModel=nativeDefault(policy.defaultModel)
  if (policy.allowed.length) {
    const previous=base.enabled ? base.allowedModels ?? [] : []
    result.enabled=true
    result.allowedModels=[...previous,...policy.allowed.filter(r=>!includes(previous,r))]
  }
  return native(result)
}
function undo(current,record) {
  if (!record) return current
  const {base,policy}=record, expected=merge(base,policy), result={...current}
  if (policy.defaultModel && same(current.defaultModel,expected.defaultModel)) result.defaultModel=base.defaultModel
  if (policy.allowed.length) {
    const added=policy.allowed.filter(r=>!base.enabled || !includes(base.allowedModels??[],r))
    const keep=(current.allowedModels??[]).filter(r=>!includes(added,r))
    if (same(current.allowedModels,expected.allowedModels) && current.enabled===expected.enabled) {
      result.enabled=base.enabled;result.allowedModels=base.allowedModels
    } else {
      result.allowedModels=keep
      if (!keep.length) result.enabled=false
    }
  }
  return result
}

function parse(value) {
  function route(r,effort=false) {
    if (r?.provider!==provider || typeof r.model!=='string' || !/^remote-[a-f0-9]{64}$/.test(r.model)) fail()
    if (effort && r.reasoningEffort!=null) {
      if (typeof r.reasoningEffort!=='string'|| !/^[a-zA-Z0-9_-]{1,64}$/.test(r.reasoningEffort)) fail()
      return {...pair(r),reasoningEffort:r.reasoningEffort}
    }
    return pair(r)
  }
  if (!Array.isArray(value.allowed)||value.allowed.length>64) fail()
  const allowed=value.allowed.map(r=>route(r))
  if (new Set(allowed.map(r=>r.model)).size!==allowed.length) fail()
  return {defaultModel:value.defaultModel===null?null:route(value.defaultModel,true),allowed}
}

export function agentPreferences(ctx,table,remote) {
  let busy=false
  function snapshot() {
    const editor=ctx.get('configEditor')
    const entry=editor?.entries().find(e=>e.options.id==='subagent-model-selection-settings' && e.options.name==='@deepseek-ai/dsh-tool-subagent/model-selection-settings')
    if (!entry || !ctx.get('subagentModelSelection')) fail()
    const current=native(entry.options.config)
    const saved=JSON.parse(table.get('routes')??'null')
    // A prepared edit may have been interrupted between two durable writes.
    const record=saved?.pending ? (same(current,native(saved.next)) ? saved.after : saved.before) : saved
    const conflict=!!record && !same(current,merge(record.base,record.policy))
    const revision=digest([current,record])
    return {entry,editor,current,record,view:{...(record?.policy??empty()),conflict,revision}}
  }
  const get=()=>{try{return snapshot().view}catch{return null}}
  async function save(value,signal) {
    if (busy) fail()
    busy=true
    try {
      const {entry,editor,current,record,view}=snapshot()
      if (!value || value.revision!==view.revision) fail()
      const policy=parse(value), clearing=!policy.defaultModel && !policy.allowed.length
      if (view.conflict && !clearing) fail()
      const additions=policy.allowed.filter(r=>!includes(view.allowed,r))
      if (policy.defaultModel && !same(policy.defaultModel,view.defaultModel)) additions.push(policy.defaultModel)
      if (additions.length) {
        const {routes}=await remote.read(signal)
        for (const r of additions) {
          const route=routes.get(r.model)
          if (!route || (r.reasoningEffort && !route.info.reasoning?.efforts.some(e=>e.id===r.reasoningEffort))) fail()
        }
      }
      signal?.throwIfAborted()
      const base=undo(current,record),next=merge(base,policy),after=clearing?null:{base,policy}
      if (!same(next,current)) {
        await table.put('routes',JSON.stringify({pending:true,before:record,after,next}))
        await editor.edit(entry,raw=>{
          if (!same(native(raw),current)) fail()
          const result={...raw,...next}
          for (const k of Object.keys(next)) if (next[k]===undefined) delete result[k]
          return result
        })
      }
      await table.put('routes',JSON.stringify(after))
      try { ctx.emit('llm/models-updated',provider) } catch { /* settings are already persisted */ }
      const updated=snapshot()
      if (!same(updated.current,next)) fail()
      return updated.view
    } finally {busy=false}
  }
  return {get,save}
}

export const defaultLoad=Object.freeze({max:6,heavy:2,adaptive:true,retries:10})
function parseLoad(value) {
  const {max,heavy,adaptive,retries}=value??{}
  if (!Number.isInteger(max) || max<1 || max>32 || !Number.isInteger(heavy) || heavy<1 || heavy>Math.min(4,max) ||
      typeof adaptive!=='boolean' || !Number.isInteger(retries) || retries<0 || retries>10) fail()
  return {max,heavy,adaptive,retries}
}
export function loadPreferences(table) {
  let writing=false
  function get() {
    const raw=table.get('loadPolicy')
    if (raw===undefined) return defaultLoad
    try { return parseLoad(JSON.parse(raw)) } catch { return {...defaultLoad,retries:0} }
  }
  async function save(value,base) {
    if (writing || !same(parseLoad(base),get())) fail()
    writing=true
    try { await table.put('loadPolicy',JSON.stringify(parseLoad(value)));return get() }
    finally { writing=false }
  }
  return {get,save}
}

export async function installAgentPreferences(ctx,remote) {
  const {defineDomain,domainTable}=await ctx.loader.import('@deepseek-ai/dsh-storage-domain')
  const {z}=await ctx.loader.import('zod')
  const db=await ctx.storageDomain.open(defineDomain({name:'llm_remote_agents',version:1,tables:{preferences:domainTable(z.string())}}))
  ctx.effect(()=>()=>db.close(),'LLM remote: subagent choices')
  const table=db.table('preferences')
  return {...agentPreferences(ctx,table,remote),routing:chatRouting(ctx,table,remote),load:loadPreferences(table)}
}
