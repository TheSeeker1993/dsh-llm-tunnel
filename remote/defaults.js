// Saved selections are native DSH routes. Remote ids include both peer and slot.
export function newOrdinaryChat({source,agent}) {
  const session=agent?.session, h=session?.header
  return source==='startup' && session?.firstLiveSeq===0 && h?.isSeeded===false &&
    h.origin===undefined && h.parentSession===undefined && (h.delegationDepth??0)===0
}

export function preferences(ctx, table) {
  const get=()=>table.get('model')??null
  async function local(sessionId, accountId) {
    const handler=ctx.connection.createSharedFetchHandler('/api')
    const req=new Request(`http://localhost/api/chatgpt-accounts?sessionId=${encodeURIComponent(sessionId)}`,accountId ? {
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'select',sessionId,accountId})
    }:undefined)
    const res=await handler.fetch(req,ctx.connection.browserPeer)
    if (!res.ok) throw Error('Cannot access local Multi-Account')
    return res.json()
  }
  async function save(value) {
    if (value===null) { await table.delete('model'); return null }
    const {provider,model,reasoningEffort,accountId}=value
    const valid=s=>typeof s==='string' && s.trim() && s.length<=512 && !/[\x00-\x1f]/.test(s)
    if (!valid(provider)||!valid(model)||(reasoningEffort!=null&&!valid(reasoningEffort))) throw Error('Invalid selection')
    const info=await ctx.llm.resolveModelInfo(provider,model)
    if (info?.provider!==provider || info.id!==model || (reasoningEffort && !info.reasoning?.efforts?.some(e=>e.id===reasoningEffort))) throw Error('Unavailable model')
    const choice={provider,model,...(reasoningEffort && {reasoningEffort})}
    if (provider==='chatgpt-session') {
      if (!valid(accountId) || !(await local('remote_default_check')).accounts.some(a=>a.id===accountId && a.configured)) throw Error('Unknown local account')
      choice.accountId=accountId
    }
    await table.put('model',choice)
    return choice
  }
  async function apply(event) {
    if (!newOrdinaryChat(event)) return
    const choice=get()
    if (!choice) return
    const {agent,signal}=event, {accountId,...selection}=choice
    signal?.throwIfAborted()
    if (accountId) {
      const id=agent.session.id, current=await local(id)
      // Only a brand-new chat may inherit Multi-Account's automatic binding.
      // This explicit default takes precedence, never alter a resumed session.
      if (current.sessionAccountId!==accountId && (await local(id,accountId)).sessionAccountId!==accountId) throw Error('Не удалось выбрать локальный аккаунт.')
    }
    signal?.throwIfAborted()
    agent.model.select(selection)
  }
  return {get,save,apply}
}

export async function installDefaults(ctx) {
  const {defineDomain,domainTable}=await ctx.loader.import('@deepseek-ai/dsh-storage-domain')
  const {z}=await ctx.loader.import('zod')
  const db=await ctx.storageDomain.open(defineDomain({name:'llm_remote_defaults',version:1,tables:{
    choices:domainTable(z.object({provider:z.string(),model:z.string(),reasoningEffort:z.string().optional(),accountId:z.string().optional()}))
  }}))
  ctx.effect(()=>()=>db.close(),'LLM remote: preferences')
  const prefs=preferences(ctx,db.table('choices'))
  ctx.on('agent/created',prefs.apply)
  return prefs
}
