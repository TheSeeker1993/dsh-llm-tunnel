import { randomUUID } from 'node:crypto'
import { issue, searchCodes, safeCode } from './search.mjs'

const key='gpt-search-v1'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const hints={
  OFF:'В меню удалённой GPT-модели нажмите «Разрешить поиск» или откройте Настройки → LLM · Клиент → ChatGPT через LLM Tunnel.',
  NOT_PINNED:'В настройках LLM · Клиент закрепите ChatGPT · LLM Tunnel. Другой поисковик не вызван.',
  NO_WEB:'Проверьте, что плагины веб-поиска DSH и LLM Remote загружены.',
  NO_SLOT:'Выберите удалённый аккаунт ChatGPT и проверьте его доступ к поиску на шлюзе.',
  REVOKED:'Проверьте разрешение слота на шлюзе. При замене подписки откройте новый чат.',
  OFFLINE:'Проверьте соединение со шлюзом в LLM · Клиент.',
  STORAGE_READ:'Не удалось прочитать разрешение. Перезапустите DSH и проверьте хранилище профиля.',
  STORAGE_CORRUPT:'Запись разрешения повреждена. Сохраните разрешение заново в LLM · Клиент.',
  STORAGE_WRITE:'Запись не подтверждена. Проверьте права на профиль и свободное место.',
  PENDING:'Настройка не завершена. Проверьте провайдер и повторно разрешите поиск в LLM · Клиент.',
  STALE:'Настройки изменились. Обновите меню и проверьте выбор.',
  BUSY:'Дождитесь завершения текущей операции.',
  CHAT_REQUIRED:'Для теста выберите открытый основной чат с запросом на этой GPT-модели.',
  TOOL_UNAVAILABLE:'Проверьте доступность web_search в текущем чате и разрешения DSH.',
  TEST_EXPIRED:'Подтверждение устарело или уже использовано. Проверьте выбранный чат.',
}
export function problem(code) {
  if (!Object.hasOwn(hints,code)) return issue(code)
  return Object.assign(Error(`GPT_SEARCH_${code}: ${hints[code]}`),{code})
}
export function publicCode(error,signal) {
  if (signal?.aborted) return safeCode(error,signal)
  const code=error?.code
  return typeof code==='string' && (Object.hasOwn(hints,code)||searchCodes.has(code)) ? code : 'FAILED'
}
export function denied(policy) {
  if (policy.storage==='read-error') return 'STORAGE_READ'
  if (policy.storage==='corrupt') return 'STORAGE_CORRUPT'
  if (policy.storage==='pending') return 'PENDING'
  return policy.enabled ? null : 'OFF'
}

// StorageDomain reads are synchronous; put() resolves after the durable write.
// Never conflate an absent grant, explicit denial and a failed lookup.
export function searchPolicy(table) {
  const corruptRevision=randomUUID()
  function get() {
    let raw
    try {raw=table.get(key)} catch {return {enabled:false,storage:'read-error',revision:null}}
    if (raw===undefined) return {enabled:false,storage:'missing',revision:'initial'}
    try {
      const saved=JSON.parse(raw)
      if (typeof saved.enabled==='boolean' && typeof saved.revision==='string' && uuid.test(saved.revision) &&
          (saved.pending===undefined || saved.pending===true && !saved.enabled)) {
        return {enabled:saved.enabled,revision:saved.revision,storage:saved.pending?'pending':'saved'}
      }
    } catch { /* do not expose stored bytes */ }
    return {enabled:false,storage:'corrupt',revision:corruptRevision}
  }
  function expect(revision) {
    const policy=get()
    if (policy.storage==='read-error') throw problem('STORAGE_READ')
    if (policy.revision!==revision) throw problem('STALE')
    return policy
  }
  async function write(enabled,pending=false) {
    const revision=randomUUID()
    try {await table.put(key,JSON.stringify({enabled,revision,...pending && {pending:true}}))}
    catch {throw problem('STORAGE_WRITE')}
    const actual=get()
    if (actual.storage==='read-error') throw problem('STORAGE_READ')
    if (actual.revision!==revision || actual.enabled!==enabled || actual.storage!==(pending?'pending':'saved')) throw problem('STORAGE_WRITE')
    return revision
  }
  return {get,expect,write}
}
