import { isIP } from 'node:net'

export const feature='gpt-search-v1'
export const searchCodes=new Set(['OFF','OLD_GATEWAY','NO_SLOT','NO_ADAPTER','REVOKED','LIMIT','TIMEOUT','ABORTED','UNCONFIRMED','INVALID','SIZE','OFFLINE','FAILED','NOT_PINNED','NO_WEB'])
export const issue=code=>Object.assign(Error(`GPT_SEARCH_${searchCodes.has(code)?code:'FAILED'}`),{code:searchCodes.has(code)?code:'FAILED'})
export const slotId=value=>typeof value==='string' && /^chatgpt:[a-zA-Z0-9_-]{1,160}$/.test(value)
export const bindingId=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
export function searchInput({account,binding,query,maxResults,budgetMs}) {
  if (!slotId(account) || !bindingId(binding) || typeof query!=='string' || !query.trim() || query.length>4000 || /[\x00-\x1f\x7f]/.test(query) ||
      !Number.isInteger(maxResults) || maxResults<1 || maxResults>10 || !Number.isInteger(budgetMs) || budgetMs<1 || budgetMs>28000) throw issue('INVALID')
  return {account,binding,query,maxResults,budgetMs}
}
export function safeCode(error,signal) {
  if (signal?.aborted) return signal.reason?.name==='TimeoutError'?'TIMEOUT':'ABORTED'
  if (searchCodes.has(error?.code)) return error.code
  if (error?.code==='SEARCH_HTTP_429') return 'LIMIT'
  if (error?.code==='SEARCH_TIMEOUT') return 'TIMEOUT'
  if (error?.code==='SEARCH_NOT_EXECUTED') return 'UNCONFIRMED'
  return 'FAILED'
}

// Links are returned as data only, never fetched by the gateway. Require a
// public-looking DNS name, no literal IP, userinfo, local suffix or secret.
function safeUrl(raw) {
  if (typeof raw!=='string'||raw.length>4096||/[\s<>"`\\\x00-\x1f]/.test(raw)) return
  try {
    const url=new URL(raw), host=url.hostname.replace(/\.$/,'')
    if (!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port||isIP(host)||
        !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(host)||
        /(?:^|\.)(?:local|localhost|home|localdomain|internal|corp|lan|test|invalid|onion|arpa|nip\.io|sslip\.io|localtest\.me)$/.test(host)) return
    if (/token|secret|signature|api[-_]?key|authorization|password|credential|sessionid|cookie|bearer|[?&](?:key|sig|auth|code|access|jwt|pass|session)=|\bsk-[a-z0-9_-]{8}|[\x00-\x1f<>]/i.test(decodeURIComponent(url.pathname+url.search))) return
    url.hash=''
    if (url.href.length<=4096) return url.href
  } catch { /* malformed or unsafe, do not return it */ }
}
export function searchOutput(result,maxResults) {
  if (!Number.isInteger(maxResults) || maxResults<1 || maxResults>10) throw issue('INVALID')
  if (result?.completed!==true || !Array.isArray(result.sources)) throw issue('UNCONFIRMED')
  if (result.sources.length>100 || Buffer.byteLength(JSON.stringify(result))>131072) throw issue('SIZE')
  const sources=[], seen=new Set()
  let truncated=result.truncated===true
  for (const source of result.sources) {
    const url=safeUrl(source?.url)
    if (!url || seen.has(url) || sources.length>=maxResults) {truncated=true;continue}
    seen.add(url)
    const item={url}
    for (const [k,limit] of [['title',300],['snippet',800],['summary',800]]) {
      const text=source[k]
      if (typeof text!=='string'||!text.trim()) continue
      if (/[<>\x00-\x1f\u202a-\u202e\u2066-\u2069]|(?:javascript|data|file):|https?:|bearer\s|(?:cookie|authorization|token|secret|password|api[-_]?key)\s*[:=]|\bsk-[a-z0-9_-]{8}|\b(?:localhost|(?:\d{1,3}\.){3}\d{1,3})\b/i.test(text)) {truncated=true;continue}
      if (text.length>limit) truncated=true
      item[k]=text.slice(0,limit)
    }
    if (typeof source.publishedAt==='string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z)?$/.test(source.publishedAt) &&
        Number.isFinite(Date.parse(source.publishedAt)) && new Date(source.publishedAt).toISOString().slice(0,10)===source.publishedAt.slice(0,10)) item.publishedAt=source.publishedAt
    sources.push(item)
  }
  const safe={completed:true,sources,truncated}
  if (Buffer.byteLength(JSON.stringify(safe))>65536) throw issue('SIZE')
  return safe
}
