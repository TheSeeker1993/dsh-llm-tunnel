import { createHash } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { excessHistoryImages } from './attachments.mjs'
import { beforeSend } from './preflight.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { bindingId,searchCodes } from './search.mjs'
import { isFamily, modelTypes } from './profiles.js'

export const provider = 'llm-remote'

// DSH's default child setting persists a pair, not an effort. Give just that
// pair a stable, resolvable default; normal chats retain the original route.
export const childKey = (id, effort) => effort ? `${id}--agent-effort-${effort}` : id

export const hasAttachments = messages => messages.some(m => m.content.some(block =>
  block.type === 'image' || block.type === 'file' || block.attachment != null))

export function validPeer(value) {
  if (value === '') return true
  if (typeof value !== 'string' || !isIPv4(value)) return false
  const [a, b] = value.split('.').map(Number)
  return a === 100 && b >= 64 && b < 128
}

function identity(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 512 || /[\x00-\x1f]/.test(value)) {
    throw new Error('Invalid gateway catalog field')
  }
  return value
}

// Persist the exact peer/account/model choice in DSH's session model route.
// A label change is harmless; a different peer or account cannot inherit a route.
export function catalogFor(peer, accounts) {
  const ids = new Set(), routes = new Map()
  const rows = accounts.map(account => {
    const id = identity(account.id), upstream = identity(account.provider), label = identity(account.label)
    if (ids.has(id)) throw new Error('Duplicate gateway account')
    ids.add(id)
    const confirmed=account.agentCatalog
    const models = account.models.map(model => {
      const original = identity(model.id), name = identity(model.name)
      const key = 'remote-' + createHash('sha256').update(JSON.stringify([peer, upstream, id, original])).digest('hex')
      if (routes.has(key)) throw new Error('Duplicate gateway model')
      const info = { id: key, provider, name: `${name} · ${label} (${upstream})`, inputModalities: ['text'] }
      if (Array.isArray(model.inputModalities) && model.inputModalities.includes('image')) info.inputModalities.push('image')
      if (model.context) {
        const { contextWindow } = model.context
        if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0) throw new Error('Invalid gateway context window')
        info.context = { contextWindow }
      }
      if (model.defaultMaxTokens !== undefined) {
        if (!Number.isSafeInteger(model.defaultMaxTokens) || model.defaultMaxTokens <= 0) throw new Error('Invalid gateway output cap')
        info.defaultMaxTokens = model.defaultMaxTokens
      }
      if (model.systemPromptUpdate === 'in-history') info.systemPromptUpdate = 'in-history'
      if (model.reasoning) {
        info.reasoning = { efforts: model.reasoning.efforts.map(e => ({ id: identity(e.id), name: identity(e.name) })) }
        if (model.reasoning.defaultEffort) info.reasoning.defaultEffort = identity(model.reasoning.defaultEffort)
      }
      routes.set(key, { info, upstream, original, accountId: id })
      const {provider:_, ...metadata}=info
      const modelRow={ ...metadata, originalId: original, name }
      if (confirmed!==undefined) {
        const records=Array.isArray(confirmed) ? confirmed.filter(m=>m?.id===original) : []
        const levels=records.length===1 ? records[0].efforts : undefined
        modelRow.agentEfforts=Array.isArray(levels) ? levels.filter(level=>info.reasoning?.efforts.some(e=>e.id===level)) : null
      }
      return modelRow
    })
    const limits = (account.limits ?? []).filter(l => Number.isFinite(l.remaining) && l.remaining >= 0 && l.remaining <= 100)
      .map(l => ({ label: identity(l.label), remaining: l.remaining, resetAt: Number.isFinite(l.resetAt) ? l.resetAt : undefined }))
    return { id, provider: upstream, label, plan: account.plan ? identity(account.plan) : undefined, models, limits,
      ...(upstream==='chatgpt-session' && account.search && {search:bindingId(account.search.binding)?{binding:account.search.binding}:
        {error:searchCodes.has(account.search.error)?account.search.error:'NO_ADAPTER'}}),
      ...(confirmed===null && {agentCatalogPending:true}) }
  })
  return { rows, routes }
}

// Preserve DSH's durable offload decision on each occurrence, including in
// summaries. Do not copy the local image digest or file path into the prompt.
function projectImages(messages) {
  return messages.map(message=>{
    if (!['user','tool'].includes(message.role) || !message.content.some(b=>b.type==='image' && b.offloaded===true)) return message
    return {...message,content:message.content.map(b=>b.type==='image' && b.offloaded===true
      ? {type:'text',text:'[Earlier image omitted by DSH to fit image limits. Read the original again if needed.]'} : b)}
  })
}

// DSH normalizes a thrown ordinary Error to UNKNOWN. Preserve the explicit
// non-retryable outcome even when the channel broke before the first chunk.
async function* dispatch(bridge, account, options) {
  try { yield* bridge.stream(account, options) }
  catch (error) {
    options.signal?.throwIfAborted()
    if (error?.code!=='REMOTE_UNCERTAIN') throw error
    yield {type:'finish',reason:{kind:'error',failure:{code:'REMOTE_UNCERTAIN',
      message:'Запрос отправлен, но результат неизвестен. Автоматический повтор отключён.'}}}
  }
}

export function createRemote(LlmAdapter, bridge, peer, changed, childDefault=()=>undefined, isLead=()=>false, checks={}) {
  let cache, expires = 0, pending, disposed = false, epoch
  const scope=new AsyncLocalStorage()
  function aliases(catalog) {
    const policy=checks.allowed?.()
    if (!Array.isArray(policy)) return []
    const active=scope.getStore()
    const rows=!active ? catalog.rows : catalog.rows.filter(row=>row.id===catalog.routes.get(active.key)?.accountId)
    return modelTypes(rows).filter(m=>policy.some(r=>r.provider===provider && r.model===m.id)).map(({id,contextWindow,efforts})=>{
      const info={provider,id,name:`${id} · ${contextWindow/1000}K`,context:{contextWindow},inputModalities:['text']}
      if (efforts.length) {
        info.reasoning={efforts:efforts.map(id=>({id,name:id}))}
        const standard=['medium','low','high','xhigh','minimal','off'].find(e=>efforts.includes(e))
        if (standard) info.reasoning.defaultEffort=standard
      }
      return info
    })
  }
  async function agentRead(signal,force=false) {
    const deadline=AbortSignal.timeout(25000)
    try { return await read(signal?AbortSignal.any([signal,deadline]):deadline,force,true) }
    catch (error) {
      signal?.throwIfAborted()
      if (deadline.aborted) throw Error('Каталог субагентов не ответил за 25 секунд. Запрос модели не отправлен.')
      throw error
    }
  }
  const preflight=beforeSend(peer?bridge:undefined,read,checks)
  const available = () => !disposed && !!peer && bridge?.status().state === 'connected'
  function publish(next) {
    const before = cache?.rows ?? []
    cache = next
    const metadata = rows => JSON.stringify(rows.map(({ limits, ...row }) => row))
    if (!disposed && metadata(before) !== metadata(next?.rows ?? [])) changed()
  }
  async function fetchCatalog(signal) {
    const started=bridge.status().epoch
    try {
      const catalog = catalogFor(peer, await bridge.catalog(signal))
      signal?.throwIfAborted()
      if (!available() || started!==bridge.status().epoch) throw new Error('Gateway is unavailable')
      expires = catalog.routes.size ? Date.now() + 15000 : 0
      publish(catalog)
      return catalog
    } catch (error) {
      if (!signal?.aborted) publish(undefined)
      throw error
    }
  }
  async function read(signal, force = false, strict = false) {
    signal?.throwIfAborted()
    if (!available()) {
      publish(undefined)
      throw new Error('Remote LLM is not connected. Check Settings → LLM · Client.')
    }
    const status=bridge.status()
    if (epoch!==status.epoch) {
      epoch=status.epoch;pending?.controller.abort();pending=undefined;publish(undefined)
    }
    // During saturation the UI can display the last snapshot for this channel.
    // New dispatches still revalidate against a fresh catalog after expiry.
    if (cache && ((!force && Date.now()<expires) || (force && !strict && status.active>=status.limit))) return cache
    if (!pending) {
      const current={controller:new AbortController(),readers:0}
      pending=current
      current.promise=fetchCatalog(current.controller.signal).finally(()=>{if(pending===current) pending=undefined})
    }
    const task=pending
    task.readers++
    let abort
    try {
      if (!signal) return await task.promise
      const canceled=new Promise((_,reject)=>{
        abort=()=>reject(signal.reason)
        signal.addEventListener('abort',abort,{once:true})
        if (signal.aborted) abort()
      })
      return await Promise.race([task.promise,canceled])
    } finally {
      if (abort) signal.removeEventListener('abort',abort)
      if (!--task.readers && pending===task) { pending=undefined;task.controller.abort() }
    }
  }
  async function exact(route, key, signal, probe=false,requiredEffort) {
    if (route !== provider) throw new Error('Wrong remote provider')
    const alias = /^(remote-[a-f0-9]{64})--agent-effort-([a-zA-Z0-9_-]{1,64})$/.exec(key)
    const id=alias ? alias[1] : key
    const catalog=typeof id==='string' && /^remote-[a-f0-9]{64}$/.test(id) ? await preflight.check(id,signal,probe,false,requiredEffort??alias?.[2]) : await read(signal)
    const entry = catalog.routes.get(id)
    const active=scope.getStore()
    if (!entry || (active?.discovery && catalog.routes.get(active.key)?.accountId!==entry.accountId)) throw new Error('Remote account or model unavailable. Select it again.')
    if (alias) {
      const {reasoning}=entry.info
      if (!reasoning?.efforts.some(e=>e.id===alias[2])) throw new Error('Agent effort unavailable')
      return {...entry,info:{...entry.info,id:key,name:`${entry.info.name} · ${alias[2]} · Subagents`,reasoning:{...reasoning,defaultEffort:alias[2]}},childEffort:alias[2]}
    }
    return entry
  }
  const adapter = new class extends LlmAdapter {
    providerInfo() { return { id: provider, name: 'LLM · Tailscale' } }
    async listModels() {
      try {
        const active=scope.getStore()
        const catalog=active?await agentRead(active.signal):await read()
        const account=active && catalog.routes.get(active.key)?.accountId
        const visible=entry=>entry && (!active || entry.accountId===account)
        const models=Array.from(catalog.routes.values()).filter(visible).map(entry => entry.info)
        try {
          const types=aliases(catalog)
          if (active?.discovery && types.length) return types
          models.push(...types)
          const child=childDefault()
          if (child?.provider===provider && child.model.includes('--agent-effort-') && visible(catalog.routes.get(child.model.split('--agent-effort-')[0]))) models.push((await exact(provider,child.model)).info)
        } catch { /* A missing child route must not hide other accounts. */ }
        return models
      }
      catch { return [] } // An offline gateway must not break other providers' pickers.
    }
    async resolveModel(route, key, signal) {
      if (route===provider && isFamily(key)) {
        const info=aliases(await agentRead(signal)).find(m=>m.id===key)
        if (!info) throw Error('Стандартная модель не подтверждена для субагентов этого чата.')
        return info
      }
      return (await exact(route, key, signal)).info
    }
    async prepareCall(route,key,signal) {
      signal?.throwIfAborted()
      // DSH runs prepareCall outside its step recovery loop. On a
      // confirmed retry reuse only the exact step's metadata, never its grant.
      const model=checks.steps?.retryInfo(route,key,signal)??await this.resolveModel(route,key,signal)
      return {model,stream:options=>this.stream(options)}
    }
    async *stream(options) {
      options.signal?.throwIfAborted()
      if (isFamily(options.model)) throw Error('Model unavailable: для отправки нужен аккаунт родительского чата.')
      const step=checks.steps?.forRequest(options)
      const entry = await exact(options.provider, options.model, options.signal,true,options.reasoningEffort)
      if (options.reasoningEffort !== undefined && !entry.info.reasoning?.efforts.some(e=>e.id===options.reasoningEffort)) {
        yield {type:'finish',reason:{kind:'error',failure:{code:'REMOTE_ROUTE',message:'Выбранный уровень рассуждений недоступен. Запрос модели не отправлен.'}}}
        return
      }
      if (step) {
        const previous=step.info
        if (previous && (previous.context?.contextWindow!==entry.info.context?.contextWindow ||
          previous.defaultMaxTokens!==entry.info.defaultMaxTokens || previous.systemPromptUpdate!==entry.info.systemPromptUpdate ||
          previous.inputModalities.join(',')!==entry.info.inputModalities.join(','))) {
          yield {type:'finish',reason:{kind:'error',failure:{code:'REMOTE_ROUTE',message:'Возможности модели изменились. Проверьте окно и уровень рассуждений.'}}}
          return
        }
        step.info=entry.info
      }
      const projected=projectImages(options.messages)
      if (hasAttachments(projected)) {
        if (!bridge.status().features?.includes('parts')) throw new Error('Для вложений обновите шлюз до 1.2.0 (attachments).')
        if (!entry.info.inputModalities.includes('image') && projected.some(m=>m.content.some(b=>b.type==='image'))) throw new Error('Эта модель не принимает изображения.')
        const offloadImages=excessHistoryImages(projected)
        if (offloadImages) {
          yield {type:'finish',reason:{kind:'error',failure:{code:'IMAGE_OFFLOAD_REQUIRED',offloadImages,
            message:`Превышен лимит изображений туннеля. Для продолжения DSH нужно исключить старые изображения: ${offloadImages}.`}}}
          return
        }
      }
      options.signal?.throwIfAborted()
      if (!available()) throw new Error('Remote LLM disconnected')
      // DSH retains replay state across routes owned by one adapter. Never send
      // another account's opaque provider data to this one.
      const messages = projected.map(message => {
        if (message.role !== 'assistant' || !message.source) return message
        const { replayState, ...source } = message.source
        if (source.provider === provider && source.model === options.model) {
          return { ...message, source: { ...source, provider: entry.upstream, model: entry.original, replayState } }
        }
        return { ...message, source }
      })
      const reasoningEffort=options.reasoningEffort ?? entry.childEffort
      const stream=dispatch(bridge,entry.accountId, { ...options,stepToken:step?.token,chatPriority:isLead(options)?'lead':'background',
        ...(reasoningEffort && {reasoningEffort}), messages, provider: entry.upstream, model: entry.original })
      for await (const chunk of stream) {
        if (chunk.type==='finish' && chunk.reason?.failure?.code==='IMAGE_OFFLOAD_REQUIRED') {
          const count=chunk.reason.failure.offloadImages
          const retained=messages.reduce((n,m)=>n+(['user','tool'].includes(m.role) ? m.content.filter(b=>b.type==='image').length : 0),0)
          if (!Number.isInteger(count) || count<1 || count>128 || count>retained || chunk.reason.kind!=='error') {
            yield {type:'finish',reason:{kind:'error',failure:{code:'IMAGE_LIMIT',message:'Шлюз не смог определить число изображений для выгрузки. Уменьшите число вложений.'}}}
            return
          }
        }
        yield chunk
        if (chunk.type==='finish') return
      }
    }
  }()
  return { adapter, read, available, epoch:()=>bridge?.status().epoch,ensure:preflight.check,recovery:preflight.snapshot,
    agentRead,withAccount:(key,signal,discovery,next)=>scope.run({key,signal,discovery},next),
    agentModels:async signal=>modelTypes((await agentRead(signal,true)).rows),
    accountLabel:id=>cache?.rows.find(row=>row.id===id)?.label,
    cachedAccount:key=>available() && epoch===bridge.status().epoch ? cache?.rows.find(r=>r.id===cache.routes.get(key)?.accountId) : undefined,
    cachedRoute:key=>available() && epoch===bridge.status().epoch ? cache?.routes.get(key) : undefined,
    close() { disposed = true; cache = undefined;scope.disable();preflight.close();pending?.controller.abort(); return bridge?.close() } }
}
