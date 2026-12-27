# Поиск по слоту в LLM Tunnel 1.10

Локальный контракт v1 реализован Multi-Account с 0.5.20. Проверка: [0.5.22](https://github.com/TheSeeker1993/dsh-chatgpt-multi-account/tree/v0.5.22), `scripts/smoke-slot-search.mjs` с модулем `gateway/search.js`. Tunnel не получает доступа к OAuth. В 0.5.18 этот сервис отсутствовал.

## Почему выбран отдельный сервис (исходная архитектура 0.3.0-rc.5 / 0.5.18)

- `@deepseek-ai/dsh-tool-web/src/search.ts` (`applyWebSearchTool`, `runSearchQueries`) выполняет один `ctx.web.search({query, maxResults, llmProvider}, signal)` на уникальную строку. По умолчанию до 10 запросов, 10 источников суммарно, 30 с. При сбое отменяет соседние вызовы, маркирует выдачу как недоверенную. `web_fetch` выбирается отдельно в `dsh-web`, а `dsh-client-ui-settings-web-search` сохраняет два разных поля.
- `@deepseek-ai/dsh-web/src/index.ts` (`selectSearchProvider`, `resolveProvider`): `listProviders()` не сообщает готовность, а `searchReady()` может вернуть true даже при ошибке выбора. Закреплённый недоступный или отсутствующий сервис означает ошибку. Автоматический выбор предпочитает `deepseek-official` для двух штатных маршрутов DeepSeek, `deepseek-search-api` для остальных. Публичного `searchByProviderId` нет. Туннель не вызывает `ctx.web.search` на шлюзе.
- `dsh-chatgpt-multi-account/index.js` и `search/auto.js` (`installAutomaticSearch`): `model-aware-search` отличается от автоматического выбора DSH. Он смотрит на `currentInitiator().session.requestContext().provider`. Только `chatgpt-session` и `openai-codex` используют ChatGPT; `llm-remote` в этот набор не входит.
- `search/provider.js:37–65,97–169,185–195`: `chatgpt-session-search` резервирует привязку инициатора через `acquireSession`, для `openai-codex` — legacy. `gpt-6.1-sol`, low, серверный `web_search` с обязательным `tool_choice` и `web_search_call.action.sources`, лимит одной сетевой отправки, `maxRetries: 0`, `AbortSignal`, до 60 с, строка до 4000 символов, до 50 результатов. Успех требует `response.web_search_call.completed`, `web_search_call.completed` либо элемента `web_search_call` со статусом `completed`. Источники — `action.sources` и аннотации `url_citation`, URL и необязательный заголовок; фрагменты и даты не гарантированы. Нет события — `SEARCH_NOT_EXECUTED`. Обычный текст модели доказательством не служит.
- `multi/accounts.js:127–157`: резервирование связано с фактическим аккаунтом, но это внутренний объект, не публичный сервис туннеля. `gateway/providers.js` (`binding`, `stream`) использует служебную привязку генерации, не живого инициатора. `@deepseek-ai/dsh-agent/src/index.ts:377–392` требует от сетевого приёмника разрешить **реального живого** агента до `withInitiator`. Подставлять искусственного агента или переключать глобальную настройку нельзя.

## Действующий контракт

Шлюз вызывает `ctx.get('chatgptSlotSearch')` на рабочем ПК. Это Host Service без Remote-методов:

```ts
interface ChatGPTSlotSearch {
  version: 1
  listSlots(): Array<{ account: string, generation: string, ready: boolean }>
  searchSlot(input: {
    account: string, generation: string, query: string,
    maxResults: number, budgetMs: number
  }, signal: AbortSignal): Promise<{
    account: string, generation: string, completed: true, truncated?: boolean,
    sources: Array<{url: string, title?: string}>
  }>
}
```

`account` совпадает с `chatgpt:<slot>` из каталога шлюза. `generation` — неприватная непрозрачная версия привязки (16–128 символов `[A-Za-z0-9_-]`), не токен и не идентификатор подписки. Она обязана меняться при замене подписки. `listSlots()` синхронный, без сети. В UI адаптера нужно сопоставление слота с первыми восемью hex-символами SHA-256 UTF-8 `JSON.stringify([account,generation])`; права хранятся по полному значению. В одной критической секции проверить ожидаемую версию и зарезервировать именно эту подписку. Удерживать резерв до завершения операции, включая отмену. Любое несовпадение или недоступность — отказ до отправки, без перепривязки и повторов. Использовать нативную реализацию hosted search, не глобальный веб-сервис. Признак `completed` выдавать только по реальному событию; `sources: []` с ним означает подтверждённую пустую выдачу. Обычный ответ и служебные поля не передавать.

В туннеле `gpt-search-v1` означает поддержку операции, не готовность слота. Клиент проверяет канал, исходный маршрут фактического запроса, живого агента, настройки и каталог, включая повторную проверку перед записью в канал. Привязка живого агента к поколению каждого использованного слота сохраняется при смене модели и переподключении. Шлюз повторно проверяет её после ответа. Коллизия коротких меток приводит к отказу. Один запрос содержит лишь `v,id,op,account,binding,query,maxResults,budgetMs`. Лимиты: 1–10 результатов, до 28 с с очередью, один поиск на слот и два на канал, до 120 принятых операций за минуту на экземпляр моста. Входной результат до 128 КиБ, очищенный до 64 КиБ. Никаких повторов после разрыва. Проверены подставной сервис и настоящий код Multi-Account с имитацией сети. Доступность поиска на конкретной подписке требует отдельного согласованного теста.
