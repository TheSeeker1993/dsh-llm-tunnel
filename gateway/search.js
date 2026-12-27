import { createHash } from 'node:crypto'
import { issue,slotId,searchInput,searchOutput,safeCode } from './search.mjs'

// Multi-Account 0.5.20+ local Host contract (chatgptSlotSearch v1).
// Never emulate an initiator, read an OAuth grant or call the global web service.
export function gatewaySearch(ctx,settings) {
  let last
  function service() {
    const api=ctx.get('chatgptSlotSearch')
    if (api?.version!==1 || typeof api.listSlots!=='function' || typeof api.searchSlot!=='function') throw issue('NO_ADAPTER')
    return api
  }
  function slots(api) {
    const records=api.listSlots()
    if (!Array.isArray(records) || records.length>128) throw issue('NO_ADAPTER')
    const seen=new Set(),labels=new Set()
    return records.map(s=>{
      if (!slotId(s?.account) || seen.has(s.account) || typeof s.generation!=='string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(s.generation)) throw issue('NO_ADAPTER')
      seen.add(s.account)
      const binding=createHash('sha256').update(JSON.stringify([s.account,s.generation])).digest('hex')
      // The owner matches slots by this short label in two independent UIs.
      // Never let an ambiguous label authorize a different subscription.
      const label=binding.slice(0,8)
      if (labels.has(label)) throw issue('NO_ADAPTER')
      labels.add(label)
      return {account:s.account,generation:s.generation,binding,ready:s.ready===true}
    })
  }
  function describe() {
    try {return {supported:true,slots:slots(service()).map(({binding,ready})=>({binding,ready})),last}}
    catch {return {supported:false,slots:[],last}}
  }
  function check(account) {
    const api=service()
    if (settings.searchEnabled!==true) throw issue('OFF')
    const slot=slots(api).find(s=>s.account===account)
    if (!slot?.ready || !Array.isArray(settings.searchSlots) || !settings.searchSlots.includes(slot.binding)) throw issue('REVOKED')
    return {api,slot}
  }
  function capability(account) {
    try {return {binding:check(account).slot.binding}}
    catch (e) {return {error:safeCode(e)}}
  }
  async function search(payload,signal) {
    const started=Date.now()
    let stage='binding',code='FAILED',count=0,slotLabel
    try {
      const {account,binding,query,maxResults,budgetMs}=searchInput(payload)
      const {api,slot}=check(account)
      if (slot.binding!==binding) throw issue('REVOKED')
      slotLabel=binding.slice(0,8)
      signal.throwIfAborted();stage='adapter'
      const response=await api.searchSlot({account,generation:slot.generation,query,maxResults,budgetMs},signal)
      signal.throwIfAborted();stage='proof'
      if (response?.account!==account || response?.generation!==slot.generation || check(account).slot.binding!==binding) throw issue('REVOKED')
      const result=searchOutput(response,maxResults)
      code='OK'; count=result.sources.length
      return result
    } catch (e) {code=safeCode(e,signal);throw issue(code)}
    finally {last={stage,code,slot:slotLabel,count,ms:Date.now()-started}}
  }
  return {describe,capability,search}
}
