// A bare ID is the provider's standard window. Never infer it by sorting
// window sizes or by comparing a display name to another account's model.
const preferred=['gpt-6.2-sol','gpt-6.1-sol','gpt-6-sol','gpt-5.6-sol']
const diagnostic=['gpt-6.3-astra','gpt-6.2-astra','gpt-6-astra']
const ordinary=['low','medium','high','xhigh']
const token=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/
export const standardId=id=>id.replace(/--ctx-\d+k$/,'')
export const isFamily=id=>typeof id==='string' && token.test(id) && !id.includes('--ctx-') && !id.startsWith('remote-') && !id.includes('--agent-effort-')

// Metadata only. A model type is never an address to which a prompt can be
// sent. The settings dialog shows the union; discovery within a chat is scoped.
export function modelTypes(rows) {
  const types=new Map(), inconsistent=new Set()
  for (const row of rows) {
    if (row.provider!=='chatgpt-session' || !row.models.length) continue
    for (const model of agentModels(row,row.models[0].id)) {
      const id=model.originalId, contextWindow=model.context?.contextWindow
      if (!isFamily(id) || !Array.isArray(model.agentEfforts) || !contextWindow) continue
      const item=types.get(id)??{id,contextWindow,efforts:[]}
      if (item.contextWindow!==contextWindow) inconsistent.add(id)
      item.efforts=[...new Set([...item.efforts,...model.efforts])]
      types.set(id,item)
    }
  }
  return [...types.values()].filter(item=>!inconsistent.has(item.id))
}

export function agentModels(row,parentKey,allowed) {
  if (row?.provider!=='chatgpt-session' || !Array.isArray(row.models) || !row.models.some(m=>m.id===parentKey) || row.agentCatalogPending) return []
  if (allowed!==undefined && !Array.isArray(allowed)) return []
  const provider=row.routeProvider??'llm-remote'
  const typed=allowed?.some(r=>r?.provider===provider && isFamily(r.model))
  const models=[]
  for (const model of row.models) {
    if (!token.test(model.originalId) || model.originalId.includes('--ctx-') || model.agentEfforts===null) continue
    if (allowed!==undefined && (typed || model.id!==parentKey)) {
      const permitted=allowed.some(r=>r?.provider===provider && (r.model===model.id ||
        (r.model===model.originalId && isFamily(r.model) && Array.isArray(model.agentEfforts) && model.context?.contextWindow)))
      if (!permitted) continue
    }
    const efforts=(model.reasoning?.efforts??[]).filter(e=>!e.hidden && token.test(e.id) &&
      (model.agentEfforts===undefined || model.agentEfforts.includes(e.id))).map(e=>e.id)
    if (!efforts.length && (model.reasoning || !model.context?.contextWindow)) continue
    models.push({...model,efforts,provider})
  }
  return models
}

export function selection(model,effort) {
  if (!model || (effort!==undefined && !model.efforts.includes(effort))) return
  const result={provider:model.provider,model:model.id}
  if (effort!==undefined) return {...result,reasoningEffort:effort}
  if (!model.efforts.length) return result
  const level=[model.reasoning.defaultEffort,'medium','low','high','xhigh','minimal','off']
    .find(id=>model.efforts.includes(id) && !['persistent','ultra','max'].includes(id))
  if (level) return {...result,reasoningEffort:level}
}

export function chooseProfile(row,parentKey,profile='high',allowed) {
  const models=agentModels(row,parentKey,allowed)
  const parent=row?.models?.find(m=>m.id===parentKey)
  if (!parent || !models.length) return
  if (typeof profile==='object' && profile!==null) {
    return selection(models.find(m=>m.originalId===profile.model),profile.effort)
  }
  const level=profile==='diagnostic'?'high':profile
  if (!ordinary.includes(level)) return
  const order=[...(profile==='diagnostic'?diagnostic:[]),...preferred,standardId(parent.originalId)]
  if (allowed?.some(r=>r?.provider===(row.routeProvider??'llm-remote') && isFamily(r.model))) order.push(...models.map(m=>m.originalId))
  for (const id of order) {
    const model=models.find(m=>m.originalId===id)
    if (!model) continue
    for (let i=ordinary.indexOf(level);i>=0;i--) {
      const choice=selection(model,ordinary[i])
      if (choice) return choice
    }
    if (!model.efforts.length) return selection(model)
  }
}

export function guidance(models,allowed) {
  if (!models.length) return 'No confirmed standard subagent model on this chat account. Do not select another account. Check DSH restrictions and clear legacy tunnel subagent settings if needed.'
  const list=models.map(m=>`${m.originalId} ${m.context?.contextWindow ?? 'unknown'} tokens: ${m.efforts.join(',')||'default only'}`)
  if (models.every(m=>allowed?.some(r=>r.provider===m.provider && r.model===m.originalId))) {
    return `For new independent subagent calls use provider ${models[0].provider}, model equal to the exact approved ID below, and reasoning_effort as requested. The host checks availability on this chat’s own account before launch. The list below is specific to this chat; never infer its options from a different account. Use only standard context windows. Do not substitute a different model or account. Use max, ultra and persistent only when requested.\n${list.join('\n')}`
  }
  const example=models.find(m=>m.originalId==='gpt-6.2-sol' && m.efforts.includes('medium'))??models[0]
  const effort=example.efforts.includes('medium')?'medium':example.efforts[0]
  return `For new independent subagent calls on this ChatGPT account, use the account profiles below. These are separate from the global list_subagent_models routes. Omit provider, model and reasoning_effort. Start the subagent tool description with [model-id:effort] (or [model-id] for the default), e.g. [${example.originalId}${effort?':'+effort:''}] followed by the task. Select the requested model and depth exactly. Use max, ultra or persistent only when requested. Only native standard windows are available. Do not infer the worker window from the parent, specify a context suffix or switch accounts. Existing agents and forks retain their own selection.\n${list.join('\n')}`
}
