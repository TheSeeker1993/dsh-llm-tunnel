# Проверка LLM Tunnel 1.10.2

## Воспроизведение

Из чистого рабочего каталога под Windows x64, после подготовки Go и Node.js по README, выполните в отдельном процессе PowerShell:

```powershell
./release.ps1
./shared/stand.ps1 -Install
```

Первый сценарий тестирует Go и JavaScript, собирает пакеты и сравнивает содержимое TGZ побайтно с файлами сборки. Второй загружает зависимости из npm в `.tools/stand` (скрипты установки отключены), распаковывает оба архива под `dist` и запускает их на пакетах 0.3.0-rc.5 и 0.4.0-rc.1. Без `-Install` использует готовые зависимости. Тест раннего fork из базового набора требует `DSH_MODULES` с путём к `node_modules` 0.4; стенд запускает его отдельно. `TUNNEL_CLIENT_RUNTIME` указывает на корень соответствующего стенда. Для повторной проверки скачанных TGZ в отдельной папке: `node shared/verify-pack.mjs <папка>` после сборки того же тега.

Дополнительные проверки из среды DSH Desktop 0.4.0-rc.1, в отдельном процессе, с чистой копией [Multi-Account v0.5.22](https://github.com/TheSeeker1993/dsh-chatgpt-multi-account/tree/v0.5.22) в `.tools/ma0522`:

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
$env:LLM_TUNNEL_MA_DIR=(Resolve-Path .tools/ma0522).Path
$env:TUNNEL_CLIENT_RUNTIME=$env:DSH_INSTALL_DIR
foreach ($test in 'shared/compatibility.cjs','shared/runtime-smoke.mjs','shared/dsh-web-smoke.mjs','remote/catalog.test.js','shared/client.test.mjs') {
  & $env:DSH_NODE_EXECUTABLE $test | Out-String
  if ($LASTEXITCODE) { throw $test }
}
& $env:DSH_NODE_EXECUTABLE shared/multi-account-smoke.mjs $env:LLM_TUNNEL_MA_DIR | Out-String
if ($LASTEXITCODE) { throw 'Multi-Account' }
& $env:DSH_NODE_EXECUTABLE .tools/ma0522/scripts/smoke-slot-search.mjs gateway/search.js 1.10.2 | Out-String
if ($LASTEXITCODE) { throw 'Slot search' }
```

## Покрытие и границы

- `shared/storage-smoke.mjs` открывает реальные StorageDomain и StorageJson в изолированных каталогах и отдельных процессах. Для проверки перехода укажите третьим аргументом папку распакованного Remote 1.10.1: `node shared/storage-smoke.mjs .tools/stand/0.4.0-rc.1/node_modules remote dist/github-1.10.1/dsh-llm-remote`. Проверены запись, холодный старт, повторное подключение, отказ записи, отзыв, повреждение и восстановление незавершённой настройки. Физическая перезагрузка компьютера не моделируется.
- В `shared/runtime-smoke.mjs` тестовая кнопка проверяется начиная с API подтверждения, через штатные ToolsService, NativeToolRegistry и WebRuntime по обоим JS-мостам до имитации `chatgptSlotSearch` и обратно. Смена слота, занятость агента, неверный nonce, отмена подтверждения и повторное использование билета не приводят к поиску. Проверки клиентских действий и подтверждения выполняются отдельно в `shared/client.test.mjs`.

- Установленный Desktop: Cordis 4.3.0, pi-ai 1.11.0. Нативный `evaluatePluginCompatibility` проверяет обе границы, релизы и prerelease, без исключений. Манифест самой Multi-Account 0.5.22 заканчивает ветку 0.3 на 0.3.4, а не на 0.3.5. Стенд 0.3.0-rc.5 проверяет Tunnel, не все комбинации версий.
- Два `LlmRuntime`, оба плагина и оба JS-моста, имитация каналов на границе helper. Проверены выбор слота, параллельность, отключение, восстановление, отмена и выгрузка. Go тестируется отдельно. Не выполнялись вход в Tailscale, сон реального ПК и проверка канала через интернет.
- `TeamService`: два дерева, проекции и повторное чтение событий, задачи, зависимости, владельцы, запрет переключения из дочернего чата. `SubagentRuntime`: старт и fork до завершения первого хода. Реальные определения инструментов управления, тестовые почтовые ящики, участники и фабрика агентов. Проверка RPC и React-контрактов не заменяет визуальной проверки меню. Полный рестарт двух DSH, живые продолжения и остановка всей команды проверяются вручную.
- `AuxiliaryModel`: первичная, общая и фиксированная модели, четыре назначения, не сами фоновые планировщики. Используются каталоги адаптеров, а не перечень вымышленных возможностей. Проверены семь уровней на синтетических отчётах, варианты 500k и 872k, штатная обработка повторного PNG 3840×2160, исключение старых изображений и ограничения файлов. Не тестировалось фактическое заполнение окна живой модели.
- Отдельный стенд Multi-Account: фиктивные учётные записи, обновление, квоты, параллельные чаты, запрет конкурирующих изменений, сохранение привязок, повторный вход и удаление. Для поиска отдельно проверены `web_search` и `chatgptSlotSearch` с имитацией SSE. Никаких реальных поисковых, модельных или платёжных запросов. Полная цепочка с реальными подписками, включая поиск из команды и подтверждение расходов смешанной команды, остаётся ручной.

## Сверка API и протокол

Использованы [официальный релиз](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1) и [руководства из этого тега](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.4.0-rc.1/docs/upgrade-guide): `agent-request-finish-event`, `cordis-associate-colon`, `cordis-event-options`, `subagent-fork-step`, `team-menu-default`, `auxiliary-models`, `compaction-pressure-trigger`, `pi-ai-1-11-model-catalog`. Проверены исходники регистраторов, адаптеров и инструментов. Не переносились неиспользуемые API запуска, `agentCarrier`, `parentAgentOptionsForDelegation`, чтение структурированного результата, таймер Cordis, конфигурация пресетов, персистентность DSH и сторонние пакеты: Tunnel их не реализует. Штатный runtime сам создаёт, возобновляет и завершает агентов. Порог сжатия и расчёт запаса ответа не переопределены.

Новые поля совместимы с прежним форматом сообщений. В каталоге опциональны `defaultMaxTokens` и `systemPromptUpdate: 'in-history'`; завершение `max-tokens` сохраняет положительный `maxTokens`. В запросе `hasSession` сообщает только о наличии ID, не доказывает личность и не заменяет проверку маршрута. Старый клиент не выставляет флаг: обычный запрос 1.9 сохраняет совместимость, вспомогательный требует прежней привязки. Старый шлюз не проверяет новый флаг. Для Persistent сохраняется изолированный непрозрачный ключ дедлайна. `REMOTE_UNCERTAIN` не означает, что списания не было. Протокол [поиска](SEARCH.md) v1 не менялся.
