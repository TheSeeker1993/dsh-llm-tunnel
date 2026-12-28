/*
Picker markup and styles adapted from dsh-chatgpt-multi-account 0.5.16 by qixxby (2026), MIT, derived from dsh-gpt-link.
https://github.com/TheSeeker1993/dsh-chatgpt-multi-account
MIT License

Copyright (c) 2026 Clukay-Fun

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Quota card mesh adapted from SmoothUI Siri Orb https://github.com/educlopez/smoothui
MIT License

Copyright (c) 2024 Eduardo Calvo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
window.__ModuleLoader__.load({
  id: 'dsh-llm-remote',
  factory(require) {
    const React = require('react')
    const { createElement: h, useEffect, useRef, useState, useSyncExternalStore } = React
    const ns = 'dsh-llm-remote'
    const copy = {
      ru: {
        teamHere:'Agent Team · этот чат', teamDefault:'Agent Team · новые чаты', teamActive:'Команда включена',
        teamConfirm:'Отключить Agent Team в этом чате? Координация и командные инструменты станут недоступны. Задачи сохранятся, кеш модели может обновиться.',
        teamFailed:'Изменение не подтверждено. Проверьте состояние Agent Team.',
        auxiliary:'В DSH 0.4 проверьте настройки вспомогательных моделей: заголовки, Timeline и перевод могут расходовать отдельную квоту, в том числе DeepSeek Flash при автовыборе. Туннель не меняет эти настройки.',
        enabledSearch:'Разрешено',
        searchPermission:'Разрешение профиля',searchMissing:'Разрешение ещё не сохранено.',searchPinnedOff:'ChatGPT выбран, но поиск запрещён. Нажмите «Разрешить поиск».',
        searchConsent:'Разрешить поиск в удалённых GPT-чатах всего профиля? Каждый поиск расходует квоту выбранного аккаунта ChatGPT. Само включение запрос не отправляет.',
        searchTest:'Выполнить тестовый GPT-поиск',searchTestConfirm:'Отправить один реальный запрос через этот слот? Будет израсходована квота ChatGPT. Повтора не будет.',
        searchTestHint:'Для теста откройте меню модели в текущем GPT-чате → GPT Search.',searchVerified:'Поиск подтверждён шлюзом',searchEmpty:'Поиск выполнен, но проверенных источников нет.',searchLast:'Последняя попытка',searchLost:'Результат не получен. Не повторяйте тест, пока не проверите расход.',
        srSTORAGE_READ:'Не удалось прочитать разрешение. Перезапустите DSH и проверьте хранилище профиля.',srSTORAGE_WRITE:'Запись не подтверждена. Проверьте права на профиль и свободное место.',srSTORAGE_CORRUPT:'Запись повреждена. Сохраните разрешение заново.',srPENDING:'Настройка прервалась. Проверьте провайдер и снова разрешите поиск.',srSTALE:'Настройки изменились. Обновите меню.',srBUSY:'Дождитесь завершения операции.',srCHAT_REQUIRED:'Нужен основной чат, в котором уже была отправка на выбранную GPT-модель.',srTOOL_UNAVAILABLE:'Проверьте доступность web_search и разрешения инструментов DSH.',srTEST_EXPIRED:'Подтверждение устарело или уже использовано. Проверьте выбранный чат.',
        stagepolicy:'Права',stagecatalog:'Каталог',stagesearch:'Поиск',stageproof:'Проверка результата',
        mixTitle:'Субагенты · Разрешить другие провайдеры', mixHint:'Для всех удалённых GPT-чатов профиля. Запуск через домашний DSH, возможен расход по тарифу модели. Только новые независимые агенты. Разрешение не включает поиск и загрузку страниц.',
        mixFind:'Проверить модели DSH', mixEmpty:'Нет доступных пар. Сначала разрешите точную пару в штатном списке субагентов DSH.',
        mixNo:'Запрещён',mixYes:'При явном выборе',mixOnce:'Только с разовым подтверждением',mixReset:'Сбросить список',
        mixApproval:'DeepSeek — только разово, на один запрос модели. Без подтверждения DSH запуск запрещён. После изменения правил запустите новых агентов.',
        mixFail:'Проверка не пройдена. Обновите список, проверьте доступ и повторите.',mixSave:'Сохранить правила субагентов',
        searchTitle:'ChatGPT через LLM Tunnel',searchCheck:'Проверить поддержку без поиска',searchEnable:'Разрешить поиск',searchStop:'Запретить поиск',searchSelection:'Поиск / загрузка страниц',
        searchGuide:'Проверьте поддержку и разрешите поиск. Для llm-remote автоматический и платный поиск DeepSeek заблокированы. Запрос уходит на рабочий ПК и расходует квоту выбранного GPT. Для загрузки страниц нужен прямой HTTP.',
        searchSetup:'Настроить ChatGPT + HTTP и разрешить поиск',searchConfirm:'Для ВСЕГО профиля DSH закрепить поиск ChatGPT · LLM Tunnel и прямую загрузку HTTP? В других чатах этот поиск будет недоступен. Выключение поиска не вернёт старого провайдера.',srHTTP_REQUIRED:'Загрузка заблокирована: выберите прямой HTTP',
        searchUnknown:'Выбор не подтверждён',searchRegistered:'Провайдер зарегистрирован',searchCount:'Источников',searchFail:'Настройка не сохранена. Проверьте выбор и поддержку.',
        srUNKNOWN:'Поддержка не проверена',srOK:'Поддержка подтверждена каталогом',srOFF:'Поиск выключен',srNO_SLOT:'Нет привязки GPT',srOLD_GATEWAY:'Обновите рабочий шлюз',srNO_ADAPTER:'На шлюзе нужен Multi-Account 0.5.20 или новее с chatgptSlotSearch v1.',srREVOKED:'Доступ отозван или привязка изменена',srLIMIT:'Лимит поиска',srTIMEOUT:'Время истекло',srABORTED:'Отменено',srUNCONFIRMED:'Нет подтверждения поиска',srINVALID:'Недопустимый запрос',srSIZE:'Ответ слишком большой',srOFFLINE:'Нет связи со шлюзом',srFAILED:'Ошибка поиска',srNOT_PINNED:'Поиск не закреплён',srNO_WEB:'Сервис поиска не подключён',
        title: 'LLM · Клиент', enabled: 'Включить туннель Tailscale', peer: 'Tailscale IPv4 рабочего шлюза',
        help: 'Для первого входа включите туннель, оставьте поле пустым и нажмите «Сохранить». Войдите в Tailscale, передайте свой IP администратору шлюза, укажите здесь IP шлюза и сохраните ещё раз.',
        where: 'В чате нажмите на модель под полем сообщения → «Удалённые модели».', unavailable: 'Недоступно',
        warning: 'Локальные модели работают напрямую с этого компьютера. Удалённые — только через шлюз, без автоматического переключения.',
        notice: 'Шлюз получает историю, результаты инструментов, код и изображения. Начиная с версии 1.2.1 шлюз очищает временные копии изображений после запроса. Для других файлов передаётся путь к копии для домашних инструментов.',
        running: 'Запросы', queued: 'В очереди', capacity: 'Лимит одновременных запросов',
        heavy:'Из них крупных', heavyHint:'До 4 крупных запросов на туннель. Ожидание до 10 минут. Лимит аккаунта — в настройках нагрузки.',
        loadTitle:'Нагрузка и повторы', loadMax:'Запросов на аккаунт', loadHeavy:'Из них крупных', loadRetries:'Повторов при сбое',
        loadHint:'Ограничиваются одновременные запросы, а не число агентов. При лимите выше 1 одно место зарезервировано для основного чата. На весь туннель — до 4 крупных запросов.',
        loadAdaptive:'Автоматически снижать нагрузку', loadAdaptiveHint:'После временных сбоев лимит аккаунта снижается, после успешных ответов постепенно восстанавливается.',
        loadRetryHint:'Повторы шага могут расходовать квоту. При 0 повторах остаются паузы аккаунта и проверка связи и модели до отправки, без генерации. После паузы провайдера дольше 30 с продолжите вручную. Отключите отдельное дополнение «Повторы удалённых запросов».',
        loadDraft:'Изменения не сохранены', loadSaving:'Сохраняем лимиты…',
        loadDefaults:'Рекомендуемые значения', loadSave:'Сохранить лимиты', loadFailed:'Сохранение лимитов не подтверждено. Проверьте значения и обновите страницу.',
        loadConflict:'Лимиты изменены в другой вкладке. Загрузите текущие значения перед редактированием.', loadCurrent:'Текущие лимиты по аккаунтам', loadPause:'Пауза до',
        agents: 'Субагенты', agentsHint: 'Здесь показаны модели со стандартным окном контекста, доступные хотя бы на одном аккаунте. Субагент запускается на аккаунте чата, только если выбранная модель там доступна, без подмены. Окно основного чата не меняется.',
        agentsScope: 'Меняется глобальный список моделей субагентов DSH. Уже действующие локальные правила сохраняются.',
        agentsLegacy: 'Сохранены старые правила туннеля. Сохранение заменит их новым списком; их также можно сбросить.',
        agentsNoList: 'Свой список не задан.', agentsChooseAll: 'Выбрать все', agentsRefresh: 'Обновить модели',
        agentsLoading: 'Загружаем модели…', agentsCatalogFailed: 'Не удалось загрузить список моделей. Попробуйте обновить его.',
        agentsUnavailable: 'DSH не предоставил настройки субагентов. Проверьте, включён ли штатный модуль выбора моделей субагентов.',
        agentsMissing: 'Некоторых выбранных моделей нет в каталоге. Чтобы заменить выбор доступными моделями, нажмите «Выбрать все», затем снимите лишние флажки.',
        agentsSave: 'Сохранить список', agentsConfirmSave: 'Заменить прежние разрешённые удалённые модели выбранными?',
        agentsDisable: 'Отключить свой список', agentsClear: 'Сбросить старые правила', agentsConfirmClear: 'Удалить правила субагентов, сохранённые туннелем? При отсутствии конфликта восстановятся прежние настройки.',
        agentsConflict: 'Глобальные правила DSH изменились. Изменить список нельзя — доступен только сброс правил туннеля.',
        agentsDraftConflict: 'Сохранённые правила изменились, пока вы выбирали модели. Ваш выбор сохранён как черновик, но применить его нельзя.', agentsDiscard: 'Отменить правки',
        agentsFailed: 'Изменение не подтверждено. Проверьте актуальные настройки DSH.', agentsCleared: 'Правила субагентов, сохранённые туннелем, удалены.',
        newChats: 'Модель по умолчанию для новых чатов', defaultFailed: 'Не удалось сохранить модель для новых чатов.',
        model: 'Выбрать модель', local: 'Локально', other: 'Другие', remote: 'Удалённые модели', search: 'Поиск модели', close: 'Закрыть',
        context: 'Окно контекста', standard: 'База', effort: 'Рассуждения', busy: 'Модель можно сменить после завершения работы.',
        persistent: 'Глубокий анализ (Persistent)', more: 'Больше токенов', bigger: 'Большой контекст может быстрее расходовать лимит.',
        persistentCost: 'Включить Persistent? Оба компьютера должны оставаться включёнными. Расход токенов может значительно вырасти.',
        creditCount: 'Сбросы', full: 'Полный сброс', until: 'До', noExpiry: 'Без срока', cancel: 'Отмена', next: 'Продолжить', spend: 'Потратить сброс',
        first: 'Сбросить лимиты этого аккаунта?', final: 'Будет потрачен один сброс. Это действие нельзя отменить.',
        resetFailed: 'Сброс недоступен. Обновите список.', unknown: 'Результат не подтверждён. Проверьте лимиты и баланс сбросов, не повторяйте действие.',
        resetDone: 'Лимиты сброшены.', nothing: 'Сбрасывать нечего.', noCredit: 'Сброс недоступен или уже использован.',
        day: 'дн.', hour: 'ч', minute: 'мин', updated: 'Обновлено', mismatch: 'Эта модель не поддерживает выбранные параметры. Измените их либо выберите другую модель.',
        preview: 'Нажмите на модель, чтобы применить выбор.', account: 'Аккаунты', provider: 'Провайдер', none: 'Нет доступных моделей',
        cost: 'Этот режим повышает расход лимита. Продолжить?', binding: 'Привязка аккаунта могла измениться. Проверьте её перед отправкой.',
        restricted: 'Перед сменой локального аккаунта верните стандартное окно контекста и обычный уровень рассуждений.',
        save: 'Сохранить', saved: 'Сохранено', ip: 'Ваш IP', loginLink: 'Войти в Tailscale', status: 'Состояние',
        starting: 'Запуск', login: 'Требуется вход', ready: 'Узел готов', connected: 'Шлюз подключён', disabled: 'Выключено',
        restarting:'Перезапуск сетевого модуля', restartAt:'Запуск в', checking:'Проверяем доступ',
        checkConnection:'Восстанавливаем связь со шлюзом', checkCatalog:'Обновляем каталог моделей', checkRoute:'Проверяем доступ к выбранной модели на том же аккаунте',
        checkProgress:'Проверка', waitingToSend:'Запросов ещё не отправлено', checkAt:'Следующая проверка в',
        disconnected: 'Нет связи со шлюзом', error: 'Ошибка', closed: 'Остановлено', refresh: 'Обновить',
        reload: 'Не удалось прочитать настройки. Обновите страницу.', invalid: 'Нужен IPv4 Tailscale (100.64.0.0–100.127.255.255) или пустое поле.',
        saveFailed: 'Не удалось сохранить настройки. Проверьте доступ к профилю.', pick: 'Удалённая модель',
        hint: 'Выберите аккаунт, затем модель для этого чата.',
        empty: 'Шлюз не предоставил моделей.', catalogError: 'Не удалось получить каталог. Проверьте соединение и разрешения шлюза.',
        failed: 'Модель не выбрана. Обновите каталог и проверьте состояние чата.', active: 'Выбрано', noQuota: 'Нет данных о лимитах',
        remaining: 'Остаётся', reset: 'Сброс', setup: 'Настройки → LLM · Клиент', using: 'Используется',
      },
      en: {
        enabledSearch:'Allowed',
        searchPermission:'Profile permission',searchMissing:'Permission has not been saved yet.',searchPinnedOff:'ChatGPT is selected but blocked. Click Allow search.',searchConsent:'Allow search in remote GPT chats across this profile? Searches use the selected ChatGPT quota. Enabling sends no search.',
        searchTest:'Run a GPT test search',searchTestConfirm:'Send one real search through this slot? It consumes ChatGPT quota. No retries.',searchTestHint:'To test, open the model menu in your current GPT chat → GPT Search.',searchVerified:'Gateway confirmed search',searchEmpty:'Search completed without verified sources.',searchLast:'Last attempt',searchLost:'Outcome unknown. Check usage before another test.',
        srSTORAGE_READ:'Cannot read permission. Restart DSH and check profile storage.',srSTORAGE_WRITE:'Save not verified. Check disk space and profile access.',srSTORAGE_CORRUPT:'Damaged setting. Save permission again.',srPENDING:'Incomplete setup. Check provider and allow search again.',srSTALE:'Settings changed. Refresh the menu.',srBUSY:'Wait for the current operation.',srCHAT_REQUIRED:'Use a root chat with a previous request on this GPT model.',srTOOL_UNAVAILABLE:'Check web_search availability and tool permissions.',srTEST_EXPIRED:'Expired or used confirmation. Check the chat.',
        searchSetup:'Set ChatGPT + HTTP and allow search',searchConfirm:'Pin ChatGPT · LLM Tunnel and direct HTTP for this entire DSH profile? Other chats cannot use this search. Disabling search will not restore the previous provider.',srHTTP_REQUIRED:'Fetch blocked: select direct HTTP',
        stagepolicy:'Permissions',stagecatalog:'Catalog',stagesearch:'Search',stageproof:'Verify results',
        mixTitle:'Subagents · Allow other providers',mixHint:'All remote GPT chats in this profile. Runs via home DSH; model charges may apply. New independent workers only. Does not authorize search or fetch.',
        mixFind:'Check DSH models',mixEmpty:'No available routes. Allow the exact pair in DSH subagent settings first.',mixNo:'Denied',mixYes:'Explicit choice',mixOnce:'Owner approval per task',mixReset:'Clear list',mixApproval:'DeepSeek requires one-time approval. If DSH cannot ask the owner, launch is denied. Start new workers after policy changes.',mixFail:'Check failed. Refresh the list and verify access.',mixSave:'Save worker rules',
        searchTitle:'ChatGPT via LLM Tunnel',searchCheck:'Check support without searching',searchEnable:'Allow search',searchStop:'Disable search',searchSelection:'Search / fetch',searchGuide:'Profile-wide: Plugins → Web search and fetch → ChatGPT · LLM Tunnel → Save. Choose direct HTTP fetch. Automatic selection may charge DeepSeek. Check support, then allow search here. Remote GPT chat account only; the query goes to the gateway and consumes GPT quota.',searchUnknown:'Selection unverified',searchRegistered:'Provider registered',searchCount:'Sources',searchFail:'Not saved. Check selection and support.',
        srUNKNOWN:'Support not checked',srOK:'Supported by catalog',srOFF:'Search disabled',srNO_SLOT:'No GPT binding',srOLD_GATEWAY:'Update the gateway',srNO_ADAPTER:'Gateway needs Multi-Account 0.5.20 or newer with chatgptSlotSearch v1.',srREVOKED:'Access revoked or binding changed',srLIMIT:'Search limit',srTIMEOUT:'Timed out',srABORTED:'Cancelled',srUNCONFIRMED:'No proof of search',srINVALID:'Invalid query',srSIZE:'Response too large',srOFFLINE:'Gateway offline',srFAILED:'Search failed',srNOT_PINNED:'Search not pinned',srNO_WEB:'Search service not connected',
        title: 'LLM · Client', enabled: 'Enable Tailscale tunnel', peer: 'Gateway Tailscale IPv4',
        help: 'For first sign-in enable the tunnel, leave the address blank and click Save. Sign in to Tailscale, give your IP to the gateway administrator, then enter the gateway IP here and save again.',
        where: 'Open the model selector below the composer → Remote models.', unavailable: 'Unavailable',
        warning: 'Local models connect directly. Remote models use only the gateway, without automatic fallback.',
        notice: 'The gateway receives history, tool results, code and images. Gateway 1.2.1 and later clean up temporary images after the request. Other files share a read-only path for home tools.',
        running: 'Requests', queued: 'Queued', capacity: 'Concurrent request limit',
        heavy:'Large requests', heavyHint:'Up to 4 large requests per tunnel. Up to 10 minutes in the queue. See load settings for the account limit.',
        loadTitle:'Load and retries', loadMax:'Requests per account', loadHeavy:'Of which large', loadRetries:'Retries per failure',
        loadHint:'Limits apply to concurrent requests, not agent count. Above 1, one slot is reserved for the main chat. Up to 4 large requests per tunnel.',
        loadAdaptive:'Reduce load automatically', loadAdaptiveHint:'Temporary failures lower the account limit. Successful responses gradually restore it.',
        loadRetryHint:'Per-step retries for temporary failures may use quota. Set 0 to disable retries, not account pauses. Before sending, the client checks connectivity and model access separately, without generating a response, even at 0 retries. Resume manually if Retry-After exceeds 30 s. Disable the separate Remote request retries extension.',
        loadDraft:'Unsaved changes', loadSaving:'Saving limits…',
        loadDefaults:'Recommended values', loadSave:'Save limits', loadFailed:'Could not confirm the changes. Check the limits and reload the page.',
        loadConflict:'Limits changed in another tab. Reload the current values before editing.', loadCurrent:'Current limits by account', loadPause:'Paused until',
        agents: 'Subagents', agentsHint: 'These models use their standard context windows and are available on at least one account. A subagent runs on the chat account only if the selected model is available there, with no substitution. The main chat keeps its context window.',
        agentsScope: 'This changes the global DSH subagent model list. Existing local rules are preserved.',
        agentsLegacy: 'Legacy tunnel rules are saved. Saving a new list replaces them; you can also reset them.',
        agentsNoList: 'No custom list is set.', agentsChooseAll: 'Select all', agentsRefresh: 'Refresh models',
        agentsLoading: 'Loading models…', agentsCatalogFailed: 'Could not load the model list. Try refreshing it.',
        agentsUnavailable: 'DSH subagent settings are unavailable. Check that the native subagent model selection plugin is enabled.',
        agentsMissing: 'Some selected models are not in the catalog. To replace the selection with available models, select all, then uncheck any you do not want.',
        agentsSave: 'Save list', agentsConfirmSave: 'Replace the previously allowed remote models with the selected models?',
        agentsDisable: 'Disable custom list', agentsClear: 'Reset legacy rules', agentsConfirmClear: 'Remove the subagent rules saved by the tunnel? If there is no conflict, the previous settings will be restored.',
        agentsConflict: 'Global DSH rules have changed. You can only reset tunnel rules, not edit the list.',
        agentsDraftConflict: 'Saved rules changed while you were selecting models. Your draft is still here, but it cannot be applied.', agentsDiscard: 'Discard edits',
        agentsFailed: 'Change not confirmed. Check the current DSH settings.', agentsCleared: 'Subagent rules saved by the tunnel were removed.',
        teamHere:'Agent Team · this chat', teamDefault:'Agent Team · new chats', teamActive:'Team enabled',
        teamConfirm:'Disable Agent Team in this chat? Coordination and team tools will be unavailable. Tasks are retained, but the model cache may change.',
        teamFailed:'Change not confirmed. Check Agent Team status.',
        auxiliary:'Check auxiliary model settings in DSH 0.4: titles, Timeline and translation may use separate quotas, including DeepSeek Flash in automatic mode. Tunnel does not change these settings.',
        newChats: 'Default model for new chats', defaultFailed: 'Could not save the default for new chats.',
        model: 'Select model', local: 'Local', other: 'Other', remote: 'Remote models', search: 'Find a model', close: 'Close',
        context: 'Context', standard: 'default', effort: 'Reasoning', busy: 'Wait until generation stops to switch models.',
        persistent: 'Deep analysis (Persistent)', more: 'More tokens', bigger: 'Larger contexts can use quota faster.',
        persistentCost: 'Enable Persistent? Keep both computers running. Token usage may rise significantly.',
        creditCount: 'Resets', full: 'Full reset', until: 'Until', noExpiry: 'No expiry', cancel: 'Cancel', next: 'Continue', spend: 'Spend reset',
        first: 'Reset limits for this account?', final: 'This spends one reset and cannot be undone.',
        resetFailed: 'Reset unavailable. Refresh the list.', unknown: 'Result unknown. Check quotas and remaining resets. Do not retry.',
        resetDone: 'Limits reset.', nothing: 'Nothing to reset.', noCredit: 'Reset unavailable or already used.',
        day: 'd', hour: 'h', minute: 'min', updated: 'Updated', using: 'In use', mismatch: 'This model does not support your settings. Change them or choose another model.',
        preview: 'Click a model to apply the selection.', account: 'Accounts', provider: 'Provider', none: 'No models available',
        cost: 'This effort increases quota usage. Continue?', binding: 'Account binding may have changed. Check it before sending.',
        restricted: 'Restore the default context window and normal reasoning before switching local accounts.',
        save: 'Save', saved: 'Saved', ip: 'Your IP', loginLink: 'Sign in to Tailscale', status: 'Status',
        starting: 'Starting', login: 'Sign-in required', ready: 'Node ready', connected: 'Gateway connected', disabled: 'Disabled',
        restarting:'Restarting network helper', restartAt:'Restart at', checking:'Checking access',
        checkConnection:'Reconnecting to the gateway', checkCatalog:'Refreshing the model catalog', checkRoute:'Checking access to the selected model on the same account',
        checkProgress:'Check', waitingToSend:'Requests not yet sent', checkAt:'Next check at',
        disconnected: 'Gateway disconnected', error: 'Error', closed: 'Stopped', refresh: 'Refresh',
        reload: 'Cannot read settings. Reload the page.', invalid: 'Enter a Tailscale IPv4 (100.64.0.0–100.127.255.255) or leave blank.',
        saveFailed: 'Could not save settings. Check profile access.', pick: 'Remote model',
        hint: 'Pick an account, then a model for this chat.',
        empty: 'No models shared by the gateway.', catalogError: 'Could not load models. Check the connection and gateway permissions.',
        failed: 'Selection failed. Refresh the catalog and check chat status.', active: 'Selected', noQuota: 'Limits unavailable',
        remaining: 'Remaining', reset: 'Resets', setup: 'Settings → LLM · Client',
      },
      zh: {
        enabledSearch:'已允许',
        searchPermission:'配置权限',searchMissing:'尚未保存权限。',searchPinnedOff:'已选 ChatGPT，但未授权。请点击允许搜索。',searchConsent:'允许此配置中的远程 GPT 对话使用搜索？搜索会消耗所选 ChatGPT 账号的额度。开启不会发送搜索。',
        searchTest:'执行 GPT 测试搜索',searchTestConfirm:'使用此账号发送一次真实搜索？会消耗 ChatGPT 额度，不会重试。',searchTestHint:'测试请打开当前 GPT 对话的模型菜单 → GPT Search。',searchVerified:'网关已确认搜索',searchEmpty:'搜索已完成，无可验证来源。',searchLast:'上次尝试',searchLost:'结果未知，请先检查用量再测试。',
        srSTORAGE_READ:'读取权限失败，请重启 DSH 并检查配置存储。',srSTORAGE_WRITE:'无法确认保存，请检查磁盘和写权限。',srSTORAGE_CORRUPT:'设置损坏，请重新保存。',srPENDING:'设置未完成，请检查提供商并重新允许搜索。',srSTALE:'设置已更改，请刷新。',srBUSY:'请等待当前操作完成。',srCHAT_REQUIRED:'需要使用此 GPT 模型发过请求的主对话。',srTOOL_UNAVAILABLE:'请检查 web_search 和工具权限。',srTEST_EXPIRED:'确认已过期或已使用，请检查对话。',
        searchSetup:'设置 ChatGPT + HTTP 并允许搜索',searchConfirm:'为整个 DSH 配置固定 ChatGPT · LLM Tunnel 和直接 HTTP 抓取？其他对话将无法使用此搜索。禁用后不会恢复原提供商。',srHTTP_REQUIRED:'已阻止抓取：请选择直接 HTTP',
        stagepolicy:'权限',stagecatalog:'目录',stagesearch:'搜索',stageproof:'验证结果',
        mixTitle:'子智能体 · 允许其他提供商',mixHint:'适用于此配置的所有远程 GPT 对话。通过家庭 DSH 运行，可能产生费用。仅限新建独立智能体，不授权搜索或网页抓取。',mixFind:'检查 DSH 模型',mixEmpty:'没有可用模型。请先在 DSH 子智能体设置中允许具体的提供商与模型。',mixNo:'禁止',mixYes:'仅明确指定',mixOnce:'每项任务由所有者确认',mixReset:'清空列表',mixApproval:'DeepSeek 仅可单次确认；无法确认时禁止启动。更改策略后请创建新的子智能体。',mixFail:'检查失败，请刷新并检查权限。',mixSave:'保存子智能体规则',
        searchTitle:'通过 LLM Tunnel 使用 ChatGPT',searchCheck:'仅检查支持，不搜索',searchEnable:'允许搜索',searchStop:'禁用搜索',searchSelection:'搜索 / 网页抓取',searchGuide:'适用于整个配置：插件 → 网络搜索与抓取 → ChatGPT · LLM Tunnel → 保存。建议直接 HTTP 抓取。自动模式可能产生 DeepSeek 费用。检查后在此允许搜索。仅限当前远程 GPT 账号，查询将发送到网关并消耗 GPT 配额。',searchUnknown:'未确认选择',searchRegistered:'提供商已注册',searchCount:'来源',searchFail:'未保存。请检查选择与支持。',
        srUNKNOWN:'尚未检查支持',srOK:'目录确认支持',srOFF:'搜索已关闭',srNO_SLOT:'未绑定 GPT 账号',srOLD_GATEWAY:'请更新网关',srNO_ADAPTER:'网关需要支持 chatgptSlotSearch v1 的 Multi-Account 0.5.20 或更高版本。',srREVOKED:'权限已撤销或绑定已更改',srLIMIT:'搜索限额',srTIMEOUT:'超时',srABORTED:'已取消',srUNCONFIRMED:'搜索未经确认',srINVALID:'无效查询',srSIZE:'响应过大',srOFFLINE:'网关离线',srFAILED:'搜索失败',srNOT_PINNED:'未固定搜索提供商',srNO_WEB:'搜索服务未连接',
        title: 'LLM · 客户端', enabled: '启用 Tailscale 隧道', peer: '网关 Tailscale IPv4',
        help: '首次登录请启用隧道，地址留空并保存。登录 Tailscale，将本机 IP 告知网关管理员，再输入网关 IP 并保存。',
        where: '在输入框下方点击模型 → 远程模型。', unavailable: '不可用',
        warning: '本地模型直接连接。远程模型只能通过网关访问，不自动切换。',
        notice: '网关接收历史、工具结果、代码和图片。网关 1.2.1 及以上版本会在请求结束后清理临时图片。其他文件仅提供供本地工具使用的只读路径。',
        running: '运行中的请求', queued: '排队中', capacity: '并发请求上限',
        heavy:'其中大型请求', heavyHint:'隧道最多并行 4 个大型请求，最多排队 10 分钟。账号上限见负载设置。',
        loadTitle:'负载与重试', loadMax:'每个账号的并发数', loadHeavy:'其中大型请求', loadRetries:'失败重试次数',
        loadHint:'此处限制的是并发请求数，而非智能体数量。上限大于 1 时为主会话预留一个位置。整个隧道最多同时处理 4 个大型请求。',
        loadAdaptive:'自动降低负载', loadAdaptiveHint:'出现临时故障时降低账号并发上限，收到成功响应后逐步恢复。',
        loadRetryHint:'每步仅在临时故障时重试，可能消耗额度。设为 0 可停用重试，但账号仍可能暂停。发送前的连接和模型可用性检查不生成回复，即使重试次数为 0 也会执行。提供商要求等待超过 30 秒时需手动继续。请停用单独安装的「远程请求重试」插件。',
        loadDraft:'更改尚未保存', loadSaving:'正在保存限制…',
        loadDefaults:'推荐值', loadSave:'保存限制', loadFailed:'无法确认保存结果，请检查设置并刷新页面。',
        loadConflict:'其他页面已修改限制。请重新加载当前值后再编辑。', loadCurrent:'各账号当前并发上限', loadPause:'暂停至',
        agents: '子智能体', agentsHint: '此处仅列出至少一个账号可用的标准上下文模型。仅当所选模型在当前会话账号可用时，才会在该账号上启动子智能体，不会改用其他模型。主会话的上下文窗口不变。',
        agentsScope: '此操作将更改 DSH 全局子智能体模型列表，保留已生效的本地规则。',
        agentsLegacy: '已保存旧版隧道规则。保存新列表会替换旧规则，也可以直接重置。',
        agentsNoList: '未设置自定义列表。', agentsChooseAll: '全选', agentsRefresh: '刷新模型',
        agentsLoading: '正在加载模型…', agentsCatalogFailed: '无法加载模型列表，请尝试刷新。',
        agentsUnavailable: 'DSH 子智能体设置不可用，请检查是否已启用原生子智能体模型选择插件。',
        agentsMissing: '部分已选模型不在目录中。若要改选可用模型，请先全选，再取消勾选不需要的模型。',
        agentsSave: '保存列表', agentsConfirmSave: '要用所选模型替换先前允许的远程模型吗？',
        agentsDisable: '停用自定义列表', agentsClear: '重置旧版规则', agentsConfirmClear: '要移除隧道保存的子智能体规则吗？没有冲突时会恢复先前的设置。',
        agentsConflict: 'DSH 全局规则已更改。只能重置隧道规则，不能修改列表。',
        agentsDraftConflict: '选择模型期间，已保存的规则发生变化。草稿仍保留，但无法应用。', agentsDiscard: '放弃修改',
        agentsFailed: '未确认更改结果，请检查当前 DSH 设置。', agentsCleared: '已移除隧道保存的子智能体规则。',
        teamHere:'智能体团队 · 当前会话', teamDefault:'智能体团队 · 新会话', teamActive:'团队已启用',
        teamConfirm:'要在当前会话中关闭智能体团队吗？协作和团队工具将不可用。任务会保留，但模型缓存可能发生变化。',
        teamFailed:'更改未确认。请检查智能体团队状态。',
        auxiliary:'请检查 DSH 0.4 的辅助模型设置：标题、Timeline 和翻译可能会消耗其他配额，自动选择时也可能使用 DeepSeek Flash。隧道不会更改这些设置。',
        newChats: '新会话默认模型', defaultFailed: '无法保存新会话默认模型。',
        model: '选择模型', local: '本地', other: '其他', remote: '远程模型', search: '搜索模型', close: '关闭',
        context: '上下文', standard: '默认', effort: '推理强度', busy: '生成期间无法切换模型。',
        persistent: '深度分析 (Persistent)', more: '更多令牌', bigger: '更大的上下文会加快配额消耗。',
        persistentCost: '启用 Persistent？两台计算机均需保持运行。令牌消耗可能显著增加。',
        creditCount: '重置次数', full: '完全重置', until: '截止', noExpiry: '永不过期', cancel: '取消', next: '继续', spend: '消耗一次重置',
        first: '重置此账号的额度？', final: '此操作将消耗一次重置，且不可撤销。',
        resetFailed: '重置不可用，请刷新列表。', unknown: '结果未确认，请核对配额和剩余次数，不要重试。',
        resetDone: '配额已重置。', nothing: '无需重置。', noCredit: '重置不可用或已使用。',
        day: '天', hour: '小时', minute: '分钟', updated: '已更新', using: '使用中', mismatch: '此模型不支持所选参数，请调整设置或选择其他模型。',
        preview: '点击模型以应用选择。', account: '账号', provider: '提供商', none: '暂无可用模型',
        cost: '此模式会消耗更多配额，继续吗？', binding: '账号绑定可能已更改，发送前请核对。',
        restricted: '切换本地账号前请恢复默认上下文窗口和普通推理强度。',
        save: '保存', saved: '已保存', ip: '本机 IP', loginLink: '登录 Tailscale', status: '状态',
        starting: '启动中', login: '请登录', ready: '节点就绪', connected: '网关已连接', disabled: '未启用',
        restarting:'正在重启网络模块', restartAt:'重启时间', checking:'检查中',
        checkConnection:'正在重新连接网关', checkCatalog:'正在刷新模型目录', checkRoute:'正在检查同一账号上的所选模型是否可用',
        checkProgress:'检查次数', waitingToSend:'尚未发送的请求数', checkAt:'下次检查时间',
        disconnected: '网关已断开', error: '错误', closed: '已停止', refresh: '刷新',
        reload: '读取设置失败，请刷新页面。', invalid: '请输入 Tailscale IPv4（100.64.0.0–100.127.255.255）或留空。',
        saveFailed: '保存失败，请检查配置权限。', pick: '远程模型', hint: '请选择账号和模型。',
        empty: '网关未共享模型。', catalogError: '读取模型失败，请检查连接和网关权限。', failed: '选择失败，请刷新目录并检查会话状态。',
        active: '已选择', noQuota: '暂无额度数据', remaining: '剩余', reset: '重置', setup: '设置 → LLM · 客户端',
      },
    }
    const border = '1px solid var(--dsw-alias-border-l1)'
    const accent = 'var(--dsw-alias-brand-primary)'
    const stack = { display: 'grid', gap: 10, minWidth: 0, overflowWrap: 'anywhere', fontSize: 13, lineHeight: 1.5 }
    const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }
    const muted = { color: 'var(--dsw-alias-label-secondary)' }
    const field = { border, background: 'var(--dsw-alias-bg-layer-1)', color: 'inherit', font: 'inherit', padding: '6px 10px', borderRadius: 8, maxWidth: '100%' }
    const button = (label, onClick, disabled, active, key) => h('button', { type: 'button', key, disabled, onClick,
      style: { ...field, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.65 : 1, ...(active && { borderColor: accent, color: accent }) } }, label)
    const alert = message => message && h('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)' } }, message)
    const progress = () => h('progress', { style: { width: '100%', height: 4, accentColor: accent } })

    async function request(query, signal, body, nonce) {
      const response = await fetch('api/dsh-llm-remote' + query, {
        credentials: 'same-origin', cache: 'no-store', signal,
        ...(body && { method: 'POST', headers: { 'content-type': 'application/json', 'x-llm-remote': nonce }, body: JSON.stringify(body) }),
      })
      const result = await response.json()
      if (!response.ok) throw Object.assign(new Error(result.error),{code:result.code})
      return result
    }

    // Closed pickers request only status, retaining the last quota snapshot for
    // the same connection. Never keep a catalog after switching gateways.
    function useSnapshot(open, settings, watch = false, selectedKey) {
      const [data, setData] = useState(null), [revision, refresh] = React.useReducer(n => n + 1, 0)
      const [loading, setLoading] = useState(true)
      const catalogSeen = useRef(null)
      const forceRefresh = useRef(false)
      useEffect(() => {
        const controller = new AbortController()
        let timer, nextCatalog=0, catalogJob, recovering=false
        // Never block the status poll on a slow catalog. Only merge catalog
        // fields into the same live activation; a late response cannot restore
        // old accounts or overwrite newer preflight information.
        async function fetchCatalog(nonce,force) {
          const job=catalogJob=new AbortController()
          try {
            const result=await request(force?'?accounts&refresh':'?accounts',AbortSignal.any([job.signal,AbortSignal.timeout(60000)]))
            if (job.signal.aborted || result.nonce!==nonce || result.state!=='connected') return
            const accounts=Array.isArray(result.accounts) ? result.accounts : undefined
            catalogSeen.current=!result.catalogError && accounts?.length && (!selectedKey || accounts.some(a=>findModel(a,selectedKey))) ? nonce : null
            nextCatalog=Date.now()+20000
            setData(old=>old?.nonce===nonce && old.state==='connected' ? {...old,accounts,
              catalogError:result.catalogError || !accounts,updatedAt:accounts ? Date.now() : null} : old)
          } catch {
            if (!job.signal.aborted) {
              catalogSeen.current=null
              nextCatalog=Date.now()+20000
              setData(old=>old?.nonce===nonce && old.state==='connected' ? {...old,accounts:undefined,catalogError:true,updatedAt:null} : old)
            }
          } finally {
            if (job===catalogJob) {catalogJob=undefined;setLoading(false)}
          }
        }
        function invalidateCatalog() {
          catalogJob?.abort(); catalogJob=undefined; catalogSeen.current=null; nextCatalog=0
        }
        let activation
        async function poll(first) {
          if (first) setLoading(true)
          let frequent=settings || open
          try {
            const result=await request('',AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]))
            if (controller.signal.aborted) return
            const connected=result.state==='connected', pending=!!result.recovery || result.state==='restarting'
            frequent ||= pending
            if (!connected || (activation && activation!==result.nonce) || (recovering && !pending)) invalidateCatalog()
            activation=result.nonce; recovering=pending
            setData(old=>!settings && connected && old?.nonce===result.nonce
              ? {...result,accounts:old.accounts,catalogError:old.catalogError,updatedAt:old.updatedAt} : {...result,updatedAt:null})
            if (!settings && watch && connected && !catalogJob && Date.now()>=nextCatalog &&
                (open || catalogSeen.current!==result.nonce)) {
              // Opening a menu or changing models can reuse the host's short
              // cache. Only explicit refresh and reset completion bypass it.
              const force = open && forceRefresh.current
              forceRefresh.current = false
              void fetchCatalog(result.nonce, force)
            }
          } catch {
            if (!controller.signal.aborted) { invalidateCatalog(); setData(null) }
          } finally {
            if (!controller.signal.aborted) {
              if (!catalogJob) setLoading(false)
              if (settings || open || watch) timer = setTimeout(poll, frequent ? 3000 : 10000)
            }
          }
        }
        void poll(true)
        return () => { controller.abort(); catalogJob?.abort(); catalogJob=undefined; clearTimeout(timer) }
      }, [open, settings, watch, revision, selectedKey])
      function savedPatch(patch) {
        setData(old => old && old.nonce === data?.nonce ? {...old,...patch} : old)
        refresh()
      }
      return { data, loading, refresh, refreshCatalog:()=>{forceRefresh.current=open;refresh()}, savedPatch, savedDefault:defaultModel=>savedPatch({defaultModel}) }
    }

    function Recovery({data,t}) {
      const {state,restarts,restartAt,recovery}=data??{}
      if (state!=='restarting' && !recovery) return null
      const when=(key,value)=>Number.isSafeInteger(value) && value>Date.now() && value<=8.64e15
        ? ` · ${t(key)} ${new Date(value).toLocaleTimeString()}` : ''
      const reason=recovery?.reason==='connection' ? 'checkConnection' : recovery?.reason==='catalog' ? 'checkCatalog' : 'checkRoute'
      return h('div',{role:'status',style:{...stack,gap:3,fontSize:12,fontVariantNumeric:'tabular-nums'}},
        state==='restarting' && h('strong',null,t('restarting'),Number.isSafeInteger(restarts) && restarts>=0 && ` #${restarts+1}`,when('restartAt',restartAt)),
        recovery && h('div',null,h('strong',null,t(reason)),
          Number.isSafeInteger(recovery.attempt) && Number.isSafeInteger(recovery.max) && ` · ${t('checkProgress')} ${recovery.attempt}/${recovery.max}`,
          Number.isSafeInteger(recovery.waiting) && ` · ${t('waitingToSend')}: ${recovery.waiting}`,when('checkAt',recovery.nextAt)))
    }

    function Activity({ data, t }) {
      if (data?.state !== 'connected' || ![data.active,data.limit,data.queued].every(n=>Number.isSafeInteger(n) && n>=0) || !data.limit) return null
      return h('div',{style:{...row,...muted,fontSize:12,fontVariantNumeric:'tabular-nums'}},
        h('span',{title:t('capacity')}, `${t('running')}: ${data.active} / ${data.limit}`),
        h('span',{style:data.queued ? {color:accent} : undefined},`${t('queued')}: ${data.queued}`),
        (data.heavyActive>0 || data.heavyQueued>0) && h('span',{title:t('heavyHint')},`${t('heavy')}: ${data.heavyActive} · ${t('queued')}: ${data.heavyQueued}`),
        data.heavyQueued>0 && h('span',{style:{flexBasis:'100%'}},t('heavyHint')))
    }

    const standardAgentId=id=>typeof id==='string' && /^[a-z0-9][a-z0-9._-]{0,95}$/i.test(id) && !/^remote-|--ctx-|--agent-effort-/i.test(id)
    const sameAgentIds=(a,b)=>a.size===b.size && [...a].every(id=>b.has(id))
    const agentModelTitle=id=>id.replace(/^gpt-/,'GPT-').replace(/-(sol|astra)$/i,(_,name)=>` ${name[0].toUpperCase()+name.slice(1)}`)

    function AgentSettings({t,data,busy,setBusy,onRefresh,savedPatch}) {
      const {nonce,agentPolicy:policy,state}=data??{}
      const connected=state==='connected'
      const [catalog,setCatalog]=useState(null), [catalogEpoch,reloadCatalog]=React.useReducer(n=>n+1,0)
      const [draft,setDraft]=useState(null), [feedback,notify]=useState('')
      const writing=useRef(null)
      useEffect(()=>()=>{writing.current?.abort()},[])
      useEffect(()=>{
        if (!nonce) return
        const c=new AbortController(), key={nonce,connected,epoch:catalogEpoch}
        setCatalog({...key,loading:true})
        async function load() {
          try {
            const result=await request('?agentModels',AbortSignal.any([c.signal,AbortSignal.timeout(60000)]))
            if (c.signal.aborted) return
            if (result.nonce!==nonce || !Array.isArray(result.agentModels)) throw Error()
            const models=new Map()
            for (const model of result.agentModels) {
              if (!standardAgentId(model?.id) || models.has(model.id)) continue
              const {id,contextWindow}=model
              const efforts=Array.isArray(model.efforts) ? [...new Set(model.efforts.filter(e=>typeof e==='string' && /^[a-z0-9_-]{1,24}$/i.test(e)))] : []
              models.set(id,{id,contextWindow,efforts})
            }
            setCatalog({...key,models})
          } catch { if (!c.signal.aborted) setCatalog({...key,error:true}) }
        }
        void load()
        return ()=>c.abort()
      },[nonce,connected,catalogEpoch])

      const activeCatalog=catalog?.nonce===nonce && catalog?.connected===connected && catalog?.epoch===catalogEpoch ? catalog : null
      const models=activeCatalog?.models
      const allowed=Array.isArray(policy?.allowed) ? policy.allowed : []
      const saved=new Set(allowed.filter(r=>r?.provider===REMOTE && standardAgentId(r.model)).map(r=>r.model))
      const hasRules=!!policy?.defaultModel || allowed.length>0
      const legacy=!!policy?.defaultModel || allowed.some(r=>r?.provider!==REMOTE || !standardAgentId(r.model))
      const selected=draft?.ids??saved
      const blocked=busy || !nonce || typeof policy?.revision!=='string'
      const draftConflict=!!draft && !!nonce && typeof policy?.revision==='string' && (draft.nonce!==nonce || draft.revision!==policy.revision)
      const editingBlocked=blocked || !!policy?.conflict || draftConflict
      const missing=!!models && [...selected].some(id=>!models.has(id))
      const canSave=!editingBlocked && !!models && !missing && selected.size>0 && (legacy || !sameAgentIds(saved,selected))
      function change(ids) {
        if (editingBlocked || !models || writing.current) return
        setDraft(sameAgentIds(saved,ids)?null:{nonce,revision:policy.revision,ids})
        notify('')
      }
      async function save(clear) {
        if (writing.current || (clear ? blocked || !hasRules : !canSave)) return
        if (!window.confirm(`${t(clear?'agentsConfirmClear':'agentsConfirmSave')}\n\n${t('agentsScope')}`)) return
        const c=writing.current=new AbortController()
        setBusy(true); notify('')
        const ids=clear ? new Set() : selected
        try {
          const agentPolicy={defaultModel:null,allowed:[...ids].map(model=>({provider:REMOTE,model})),revision:policy.revision}
          const {agentPolicy:next}=await request('',AbortSignal.any([c.signal,AbortSignal.timeout(30000)]),{action:'agents',agentPolicy},nonce)
          if (c.signal.aborted) return
          if (next?.defaultModel!==null || next.conflict || typeof next.revision!=='string' || !Array.isArray(next.allowed) ||
            next.allowed.length!==ids.size || !sameAgentIds(new Set(next.allowed.filter(r=>r?.provider===REMOTE).map(r=>r.model)),ids)) throw Error()
          setDraft(null); savedPatch({agentPolicy:next}); notify(clear?'agentsCleared':'saved')
        } catch { if(!c.signal.aborted){ notify('agentsFailed'); onRefresh() } }
        finally { if (!c.signal.aborted) { writing.current=null; setBusy(false) } }
      }
      if (!data && !draft) return null
      return h('section',{style:{...stack,borderTop:border,paddingTop:14},'aria-label':t('agents')},
        h('h3',{style:{fontSize:15,margin:0}},t('agents')),
        h('div',{style:muted},t('agentsHint')),
        h('div',{style:muted},t('agentsScope')),
        data && !policy && alert(t('agentsUnavailable')),
        legacy ? h('div',null,t('agentsLegacy')) : policy && !hasRules && h('div',{style:muted},t('agentsNoList')),
        policy?.conflict && alert(t('agentsConflict')),
        draftConflict && alert(t('agentsDraftConflict')),
        h('div',{style:row},
          button(t('agentsRefresh'),reloadCatalog,!nonce || busy || activeCatalog?.loading),
          !!models?.size && button(t('agentsChooseAll'),()=>change(new Set(models.keys())),editingBlocked || sameAgentIds(selected,new Set(models.keys())))),
        nonce && (!activeCatalog || activeCatalog.loading) && h('span',{role:'status',style:muted},t('agentsLoading')),
        activeCatalog?.error && alert(t('agentsCatalogFailed')),
        models?.size===0 && h('span',{role:'status',style:muted},t('none')),
        !!models?.size && h('div',{role:'group','aria-label':t('agents'),style:{...stack,gap:4}},[...models.values()].map(({id,contextWindow,efforts})=>
          h('label',{key:id,style:{...row,border,borderRadius:8,padding:'6px 10px'}},
            h('input',{type:'checkbox',checked:selected.has(id),disabled:editingBlocked,onChange:e=>{
              const next=new Set(selected)
              if(e.target.checked) next.add(id); else next.delete(id)
              change(next)
            }}),
            h('strong',null,agentModelTitle(id)),
            Number.isSafeInteger(contextWindow) && contextWindow>0 && h('span',{style:muted},`${t('context')}: ${contextWindow%1000===0?`${contextWindow/1000}K`:contextWindow}`),
            !!efforts.length && h('span',{style:muted},`${t('effort')}: ${efforts.join(', ')}`)))),
        missing && models.size>0 && h('div',{style:muted},t('agentsMissing')),
        h('div',{style:row},
          button(t('agentsSave'),()=>save(false),!canSave,true),
          hasRules && button(t(legacy?'agentsClear':'agentsDisable'),()=>save(true),blocked),
          draft && !policy?.conflict && button(t('agentsDiscard'),()=>{setDraft(null);notify('')},busy),
          feedback && feedback!=='agentsFailed' && h('span',{role:'status'},t(feedback))),
        feedback==='agentsFailed' && alert(t(feedback)))
    }

    const recommendedLoad={max:6,heavy:2,adaptive:true,retries:10}
    const sameLoad=(a,b)=>Object.keys(recommendedLoad).every(key=>a?.[key]===b?.[key])
    function LoadSettings({t,data,busy,setBusy,savedPatch,refresh}) {
      const {loadPolicy,nonce}=data
      const [draft,setDraft]=useState(null), [feedback,notify]=useState('')
      const writing=useRef(null)
      useEffect(()=>()=>{writing.current?.abort()},[])
      const current=draft?.value??loadPolicy
      const conflict=draft && !sameLoad(draft.base,loadPolicy) && !sameLoad(current,loadPolicy)
      const blocked=busy || !nonce || !!conflict
      function change(patch) {
        const value={...current,...patch}
        value.heavy=Math.min(value.heavy,value.max,4)
        setDraft(sameLoad(value,loadPolicy)?null:{base:loadPolicy,value})
        notify('')
      }
      function count(label,key,min,max) {
        return h('label',{style:{...stack,gap:4}},t(label),h('select',{
          style:{...field,width:'100%',fontVariantNumeric:'tabular-nums'},value:current[key],disabled:blocked,
          onChange:e=>change({[key]:Number(e.target.value)})},
          Array.from({length:max-min+1},(_,i)=>h('option',{key:i,value:min+i},min+i))))
      }
      async function save() {
        if (blocked || writing.current || sameLoad(current,loadPolicy)) return
        const c=writing.current=new AbortController()
        setBusy(true); notify('loadSaving')
        try {
          const {max,heavy,adaptive,retries}=current
          const result=await request('',c.signal,{action:'loadPolicy',base:draft.base,loadPolicy:{max,heavy,adaptive,retries}},nonce)
          if (c.signal.aborted) return
          if (!sameLoad(current,result.loadPolicy)) throw Error()
          setDraft(null);savedPatch({loadPolicy:result.loadPolicy});notify('saved')
        } catch { if(!c.signal.aborted){notify('loadFailed');refresh()} }
        finally { writing.current=null;setBusy(false) }
      }
      const now=Date.now()
      const lanes=(data.state==='connected' && Array.isArray(data.lanes) ? data.lanes : [])
        .filter(lane=>lane.active>0 || lane.queued>0 || lane.limit<loadPolicy.max || lane.pausedUntil>now)
      return h('section',{style:{...stack,borderTop:border,paddingTop:14},'aria-label':t('loadTitle')},
        h('h3',{style:{fontSize:15,margin:0}},t('loadTitle')),
        h('div',{style:{...stack,gridTemplateColumns:'repeat(auto-fit,minmax(min(150px,100%),1fr))',alignItems:'end'}},
          count('loadMax','max',1,32),count('loadHeavy','heavy',1,Math.min(current.max,4)),count('loadRetries','retries',0,10)),
        h('div',{style:muted},t('loadHint')),
        h('label',{style:row},h('input',{type:'checkbox',role:'switch',checked:current.adaptive,disabled:blocked,
          onChange:e=>change({adaptive:e.target.checked})}),t('loadAdaptive')),
        current.adaptive && h('div',{style:muted},t('loadAdaptiveHint')),
        h('div',{style:muted},t('loadRetryHint')),
        h('div',{style:row},button(t('loadSave'),save,blocked||sameLoad(current,loadPolicy),true),
          button(t('loadDefaults'),()=>change(recommendedLoad),blocked||sameLoad(current,recommendedLoad)),
          conflict && button(t('refresh'),()=>{setDraft(null);notify('');refresh()},busy),
          !conflict && feedback!=='loadFailed' && (feedback || !sameLoad(current,loadPolicy)) &&
            h('span',{role:'status',style:muted},t(feedback || 'loadDraft'))),
        conflict ? alert(t('loadConflict')) : feedback==='loadFailed' && alert(t(feedback)),
        lanes.length>0 && h('div',{style:{...stack,gap:4,fontVariantNumeric:'tabular-nums'}},
          h('strong',null,t('loadCurrent')),
          lanes.map(({key,label,active,queued,limit,pausedUntil},i)=>h('div',{key:key??i,style:row},
            h('strong',{style:{overflowWrap:'anywhere'}},`${label??''} · #${key??i+1}`),
            h('span',null,`${t('running')}: ${active} / ${limit}`),
            h('span',{style:muted},`${t('queued')}: ${queued}`),
            pausedUntil>now && h('span',{style:{color:accent}},`${t('loadPause')} ${new Date(pausedUntil).toLocaleTimeString()}`)))))
    }

    function searchState(search,account) {
      const pinned=search?.selected==='llm-tunnel-chatgpt'
      const binding=account?.provider===CHAT && account.search?.binding
      const slot=typeof binding==='string' && /^[a-f0-9]{64}$/.test(binding) ? binding.slice(0,8) : null
      const storageError=({'read-error':'STORAGE_READ',corrupt:'STORAGE_CORRUPT',pending:'PENDING'})[search?.storage]
      const support=!search?.connected?'OFFLINE':!search.registered?'NO_WEB':account ?
        search.protocol!=='gpt-search-v1'?'OLD_GATEWAY':slot?'OK':account.search?.error||'NO_SLOT':search.support
      const on=!!(pinned && search?.storage==='saved' && search.enabled && slot && support==='OK')
      return {pinned,slot,storageError,support,on}
    }
    async function searchAction(action,{data,t,sessionId,model,account},signal) {
      const {search,nonce}=data
      const selected=account?{model,binding:account.search?.binding}:{}
      const post=(action,fields)=>request('',signal,{action,search:fields},nonce)
      if (action==='test') {
        const {challenge}=await post('searchPrepare',{...selected,sessionId,revision:search.revision})
        if (!challenge?.token || challenge.slot!==searchState(search,account).slot) throw Error()
        signal.throwIfAborted()
        if (!window.confirm(`${t('searchTestConfirm')}\n\n${account.label} · #${challenge.slot}\n${challenge.query}`)) return
        signal.throwIfAborted()
        const result=await post('searchTest',{token:challenge.token,confirmed:true})
        if (result.test?.completed!==true || result.test.slot!==challenge.slot) throw Error()
        return result
      }
      if (action==='check') {
        const result=await request('?searchCheck',signal)
        if (result.nonce!==nonce) throw Error()
        return result
      }
      const enabled=action==='setup'||!search.enabled
      if (enabled && !window.confirm(action==='setup'?`${t('searchConfirm')}\n${t('searchConsent')}`:t('searchConsent'))) return
      const result=await post('searchPolicy',{enabled,revision:search.revision,...enabled && selected,
        ...action==='setup' && {pinWeb:true,webRevision:search.webRevision}})
      const readback=await request('',signal)
      if (readback.nonce!==nonce || readback.search?.storage!=='saved' || readback.search.enabled!==enabled ||
          readback.search.revision===search.revision || readback.search.revision!==result.search?.revision ||
          enabled && readback.search.selected!=='llm-tunnel-chatgpt') throw Object.assign(Error(),{code:'STALE'})
      return {search:readback.search}
    }
    function SearchPanel(props) {
      const {data,t,busy,setBusy,savedPatch,account,sessionId}=props, search=data.search
      const [feedback,setFeedback]=useState(null), active=useRef(null)
      useEffect(()=>()=>{active.current?.abort()},[])
      const {pinned,slot,support,on,storageError}=searchState(search,account)
      const canWrite=!busy && search.storage!=='read-error'
      const canEnable=canWrite && search.connected && search.registered && (!account || !!slot)
      const needsSetup=!pinned || search.fetch!=='http'
      const last=search.last
      const label=id=>id==='unknown'?t('searchUnknown'):id
      async function run(action) {
        if (busy || active.current) return
        const ctrl=active.current=new AbortController()
        ctrl.test=action==='test'
        setBusy(true);setFeedback(null)
        try {
          const result=await searchAction(action,props,AbortSignal.any([ctrl.signal,AbortSignal.timeout(action==='test'?90000:35000)]))
          if (!result || ctrl.signal.aborted) return
          savedPatch({search:result.search})
          if (action!=='check') setFeedback(result.test?{proof:result.test}:{saved:result.search.revision})
        } catch(e) {
          if (!ctrl.signal.aborted) {
            const key='sr'+e.code
            setFeedback({error:Object.hasOwn(copy.en,key)?key:action==='test'?'searchLost':'searchFail',
              uncertain:action==='test' && ['TIMEOUT','ABORTED','FAILED','UNCONFIRMED','OFFLINE'].includes(e.code)})
            savedPatch({})
          }
        } finally {active.current=null;setBusy(false)}
      }
      const proof=feedback?.proof
      return h('div',{style:{...stack,gap:6,paddingTop:6,fontSize:13}},
        !account && h('strong',null,t('searchTitle')),
        h('div',{role:'status'},t('searchPermission'),': ',h('b',null,search.enabled?t('enabledSearch'):t('srOFF')),
          ' · ',t(data.state),' · ',search.protocol||'—',slot && ` · #${slot}`),
        storageError ? alert(t('sr'+storageError)) : search.storage==='missing' && h('div',{style:muted},t('searchMissing')),
        pinned && !search.enabled && !storageError && alert(t('searchPinnedOff')),
        !pinned && alert(t('srNOT_PINNED')),search.fetch!=='http' && alert(t('srHTTP_REQUIRED')),
        h('div',{style:muted},t('searchSelection'),': ',label(search.selected),' / ',label(search.fetch)),
        h('div',{role:'status'},t('sr'+support)),
        !account && h('div',{style:muted},t('searchGuide'),' ',t('searchTestHint')),
        h('div',{style:row},
          !account && button(t('searchCheck'),()=>run('check'),busy),
          needsSetup && button(t('searchSetup'),()=>run('setup'),!canEnable||!Number.isSafeInteger(search.webRevision),true),
          (search.enabled||pinned) && button(t(search.enabled?'searchStop':'searchEnable'),()=>run('toggle'),search.enabled?!canWrite:!canEnable,!search.enabled),
          sessionId && button(t('searchTest'),()=>run('test'),busy||!on),
          active.current?.test && button(t('cancel'),()=>{active.current?.abort();setFeedback({error:'searchLost'})},false)),
        active.current && progress(),feedback?.error && alert(t(feedback.error)),
        feedback?.uncertain && alert(t('searchLost')),
        feedback?.saved && feedback.saved===search.revision && h('span',{role:'status'},t('saved')),
        proof && h('div',{role:'status',style:{overflowWrap:'anywhere'}},`${proof.count?t('searchVerified'):t('searchEmpty')} · #${proof.slot} · ${proof.ms} ms · ${t('searchCount')}: ${proof.count}`,
          proof.urls.map(url=>h('div',{key:url,style:muted},url))),
        last && (!account || last.slot===slot) && h('div',{style:muted},`${t('searchLast')}: ${t('stage'+last.stage)} · ${last.code==='OK'?'OK':t('sr'+last.code)} · #${last.slot??'—'} · ${last.ms} ms · ${t('searchCount')}: ${last.count}`))
    }

    function Permissions({data,t,busy,setBusy,savedPatch}) {
      const [models,setModels]=useState(null), [edit,setEdit]=useState(null), [message,setMessage]=useState('')
      const [pending,setPending]=useState(''),controller=useRef(null)
      useEffect(()=>()=>controller.current?.abort(),[])
      const policy=edit??data.mixed
      const same=(a,b)=>a.provider===b.provider && a.model===b.model
      async function run(action) {
        if (busy) return
        setBusy(true);setPending(action);setMessage('')
        const abort=controller.current=new AbortController()
        try {
          const query=action==='lookup'?'?mixedModels':''
          const body=query?undefined:{action,mixed:policy}
          const result=await request(query,AbortSignal.any([abort.signal,AbortSignal.timeout(30000)]),body,data.nonce)
          if (abort.signal.aborted) return
          if (query && result.nonce!==data.nonce) throw Error()
          if (query && action==='lookup') setModels(result.mixedModels)
          else if (result.mixed) {savedPatch({mixed:result.mixed});setEdit(null)}
          else throw Error()
          if (body) setMessage('saved')
        } catch {if (!abort.signal.aborted) setMessage('mixFail')}
        finally {setBusy(false);setPending('')}
      }
      function change(patch){setEdit({...policy,...patch});setMessage('')}
      const entries=[...(models??[]),...policy.routes.filter(r=>!models?.some(m=>same(r,m))).map(r=>({...r,stale:true}))]
      const feedback=message && (message==='saved'?h('span',{role:'status'},t(message)):alert(t(message)))
      const conflict=edit && edit.revision!==data.mixed.revision
      return h('div',{style:stack},
        h('div',{style:{...stack,borderTop:border,paddingTop:14}},
          h('label',{style:row},h('input',{type:'checkbox',role:'switch',checked:policy.enabled,disabled:busy,onChange:e=>change({enabled:e.target.checked})}),h('strong',null,t('mixTitle'))),
          h('div',{style:muted},t('mixHint')),
          policy.enabled && h('div',{style:stack},h('div',{style:row},button(t('mixFind'),()=>run('lookup'),busy),button(t('mixReset'),()=>change({routes:[]}),busy||!policy.routes.length)),
            pending==='lookup' && progress(),models?.length===0 && h('span',{role:'status'},t('mixEmpty')),
            entries.map(m=>{
              const {provider,model}=m,value=policy.routes.find(r=>same(m,r))?.mode??'no'
              return h('label',{key:JSON.stringify([provider,model]),style:stack},h('bdi',null,provider,' / ',model,' · ',m.stale?(models?t('unavailable'):t('mixFind')):m.efforts.join(', ')||'—'),
                h('select',{style:field,value,disabled:busy,onChange:e=>{
                  const routes=policy.routes.filter(r=>!same(r,m)),mode=e.target.value
                  if (mode!=='no') routes.push({provider,model,mode});change({routes})
                }},h('option',{value:'no'},t('mixNo')),(!m.onceOnly || value==='explicit') && h('option',{value:'explicit',disabled:!!m.stale},t('mixYes')),h('option',{value:'once',disabled:!!m.stale},t('mixOnce'))))
            }),h('div',{style:muted},t('mixApproval'))),
          h('div',{style:row},button(t('mixSave'),()=>run('mixed'),busy||!edit||conflict,true),edit && button(t('refresh'),()=>{setEdit(null);setModels(null);setMessage('')},busy)),
          conflict && alert(t('mixFail')),pending==='mixed' && progress()),
        feedback)
    }

    function Settings({ t }) {
      const { data, loading, refresh, savedDefault, savedPatch } = useSnapshot(false, true)
      const [agentBusy,setAgentBusy] = useState(false)
      const [draft, setDraft] = useState(null), [saving, setSaving] = useState(false), [feedback, setFeedback] = useState('')
      const controller = useRef(null)
      useEffect(() => () => controller.current?.abort(), [])
      const current = draft ?? data
      function change(patch) {
        setFeedback('')
        setDraft({ peer: current.peer, enabled: current.enabled, nonce: current.nonce, ...patch })
      }
      async function save() {
        setSaving(true); setFeedback('')
        const { signal } = controller.current = new AbortController()
        try {
          await request('', signal, { peer: current.peer.trim(), enabled: current.enabled }, current.nonce)
          if (!signal.aborted) { setDraft(null); setFeedback('saved'); refresh() }
        } catch (e) {
          if (!signal.aborted) {
            if (e.message === 'reload') { setDraft(null); refresh() }
            setFeedback(['invalid', 'reload'].includes(e.message) ? e.message : 'saveFailed')
          }
        } finally { if (!signal.aborted) setSaving(false) }
      }
      async function clearDefault() {
        setSaving(true); setFeedback('')
        const { signal } = controller.current = new AbortController()
        try {
          const value = await request('', signal, {action:'default',defaultModel:null}, data.nonce)
          if (value.defaultModel !== null) throw Error()
          if (!signal.aborted) savedDefault(null)
        } catch { if (!signal.aborted) setFeedback('defaultFailed') }
        finally { if (!signal.aborted) setSaving(false) }
      }
      return h('section', { style: { ...stack, maxWidth: 660, gap: 16 } },
        h('h2', { style: { fontSize: 18, margin: 0 } }, t('title')),
        (saving || loading) && progress(), !data && !loading && alert(t('reload')),
        data && h('div', { style: stack },
          data.state!=='restarting' && h('div', { role: 'status' }, t('status'), ': ', h('b', null, t(data.state)), data.message && ` · ${data.message}`),
          h(Recovery,{data,t}),
          h(Activity,{data,t}),
          data.ip && h('div', null, t('ip'), ': ', h('code', { style: { userSelect: 'all' } }, data.ip)),
          data.url && h('a', { href: data.url, target: '_blank', rel: 'noopener noreferrer', style: { color: accent } }, t('loginLink'))),
        current && h('div', { style: stack },
          h('strong', { style: { borderLeft: '3px solid var(--dsw-alias-state-warn-primary)', paddingLeft: 10 } }, t('warning')),
          h('div', { style: muted }, t('auxiliary')),
          h('label', { style: row }, h('input', { type: 'checkbox', disabled: saving, checked: current.enabled, onChange: e => change({ enabled: e.target.checked }) }), t('enabled')),
          data?.defaultModel && h('label', { style: row }, h('input', { type: 'checkbox', disabled: saving || agentBusy, checked:true, onChange:clearDefault }), t('newChats')),
          h('label', { style: stack }, t('peer'), h('input', { style: field, autoComplete: 'off', disabled: saving, value: current.peer, placeholder: '100.64.0.1', onChange: e => change({ peer: e.target.value }) })),
          h('div', { style: muted }, t('help')),
          h('div', { style: row }, button(t('save'), save, saving || agentBusy || !draft || !data, true), feedback === 'saved' && h('span', { role: 'status' }, t('saved'))),
          feedback && feedback !== 'saved' && alert(t(feedback))),
        data?.search && h(SearchPanel,{key:'search:'+data.nonce,data,t,busy:saving||agentBusy||!!draft,setBusy:setAgentBusy,savedPatch}),
        h(AgentSettings,{data,t,busy:saving||agentBusy,setBusy:setAgentBusy,onRefresh:refresh,savedPatch}),
        data?.mixed && h(Permissions,{key:data.nonce,data,t,busy:saving||agentBusy,setBusy:setAgentBusy,savedPatch}),
        data?.loadPolicy && h(LoadSettings,{key:`load:${data.nonce}`,data,t,busy:saving||agentBusy,setBusy:setAgentBusy,savedPatch,refresh}),
        h('div', { style: { borderTop: border, paddingTop: 12 } }, h('strong', null, t('where')), ' ', t('hint'), ' ', t('notice')))
    }

    const pickerCss = `
@property --lrt-orb-angle { syntax: "<angle>"; inherits: false; initial-value: 0deg }
.lrt-icon{width:28px;height:28px;border-radius:var(--dsw-radius-sm);border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.lrt-icon:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.lrt-icon:disabled{cursor:default}
.lrt-icon[data-spin="true"] svg{animation:lrt-spin .9s linear infinite}
.lrt-input{flex:1;min-width:0;height:32px;border-radius:var(--dsw-radius-md);border:.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:13px;padding:0 10px}
.lrt-section-label,.lrt-header-updated,.lrt-model-recommendation { font-size:10px; line-height:16px; color:var(--dsw-alias-label-tertiary); font-weight:400; font-variant-numeric:tabular-nums }
.lrt-picker-head .lrt-picker-provider-tabs { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:5px; flex:0 1 127px; min-width:0; margin-inline-end:auto }
.lrt-picker-head .lrt-picker-provider-tabs>.lrt-model-cell { justify-content:center; text-align:center; font-size:11px; line-height:16px; height:30px; min-height:30px; padding:3px 4px }
.lrt-picker-provider-tabs>.lrt-model-cell[aria-pressed=true] { color:var(--dsw-alias-state-business-primary); border-color:var(--dsw-alias-state-business-primary) }
.lrt-picker-widget .lrt-picker-head:has(.lrt-picker-provider-tabs) { gap:5px; padding:4px 12px; flex-wrap:wrap }
.lrt-picker-dialog.lrt-picker-widget{position:fixed;inset:auto;margin:0;max-width:calc(100vw - 16px);max-height:var(--lrt-widget-height,620px);z-index:1000;border-radius:12px;clip-path:inset(0 round 12px);box-shadow:0 8px 28px color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent)}
.lrt-picker-dialog.lrt-picker-widget:popover-open{display:block}
.lrt-picker-dialog.lrt-picker-widget::backdrop{background:transparent;pointer-events:none}
.lrt-picker-widget>.lrt-picker-shell{max-height:calc(var(--lrt-widget-height,620px) - 2px)}
.lrt-picker-widget .lrt-picker-head{padding:8px 10px 6px}
.lrt-picker-widget .lrt-picker-head strong{font-size:13px}
.lrt-picker-widget .lrt-picker-shell>.lrt-picker-head{border-radius:11px 11px 0 0}

/* Four peer groups: a single compact rhythm, without redundant captions. */
.lrt-picker-shell .lrt-picker-list{gap:7px}
.lrt-picker-shell .lrt-picker-list>.lrt-account-mini-grid,
.lrt-picker-shell .lrt-picker-list>.lrt-reset-menu,
.lrt-picker-shell .lrt-picker-list>.lrt-efforts,
.lrt-picker-shell .lrt-picker-list>.lrt-model-grid{box-sizing:border-box;flex:none;width:100%;min-width:0;margin:0;padding:6px;border:1px solid var(--dsw-alias-border-l2);border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 55%,var(--dsw-alias-bg-module-platform));gap:5px}
.lrt-picker-shell .lrt-picker-list>.lrt-account-mini-grid{align-items:stretch}
.lrt-picker-shell .lrt-picker-list>.lrt-model-grid:empty{display:none}

.lrt-account-mini-card>.lrt-mini-orb{clip-path:inset(calc(100% - var(--lrt-account-quota-fill,0%)) 0 0 0);transition:clip-path .65s cubic-bezier(.22,1,.36,1)}
.lrt-account-mini-card[data-quota-stale=true]>.lrt-mini-orb{opacity:.65}
@media(prefers-reduced-motion:reduce){.lrt-account-mini-card>.lrt-mini-orb{transition:none}}

.lrt-account-mini-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;flex:none;padding:5px 0;min-width:0}
.lrt-account-mini-grid>.lrt-account-mini-card{position:relative;isolation:isolate;overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:2px;min-width:0;height:86px;padding:6px;border:1px solid var(--dsw-alias-border-l3);border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:10px;line-height:13px;text-align:center;cursor:pointer}
.lrt-account-mini-card>strong,.lrt-account-mini-card>span:not(.lrt-mini-orb){position:relative;z-index:1;display:block;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lrt-account-mini-card>.lrt-account-mini-name{font-size:11px;line-height:15px;font-weight:500}
.lrt-account-mini-card>span:not(.lrt-mini-orb){color:var(--dsw-alias-label-secondary);font-size:9px;line-height:12px}
.lrt-account-mini-grid>.lrt-account-mini-card[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-state-business-primary) 30%,transparent)}
.lrt-account-mini-card>.lrt-account-mini-active{color:var(--dsw-alias-state-business-primary)!important}
.lrt-account-mini-card:hover:not(:disabled) .lrt-card-orb,.lrt-account-mini-card:focus-visible .lrt-card-orb{opacity:.45;filter:saturate(1.2)}
.lrt-account-mini-card:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.lrt-account-mini-card:disabled{opacity:.5;cursor:default}
@media(max-width:380px){.lrt-account-mini-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.lrt-picker-list .lrt-efforts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;padding-top:3px}
.lrt-picker-list .lrt-efforts[data-six=true]{grid-template-columns:repeat(3,minmax(0,1fr))}
.lrt-efforts .lrt-context{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(66px,1fr));gap:5px;align-items:center}
.lrt-context>span,.lrt-context>small{grid-column:1/-1;line-height:1.35;color:var(--dsw-alias-label-secondary);font-size:10px}
.lrt-picker-list .lrt-efforts>span{grid-column:1/-1;font-size:10px;margin:0;line-height:14px}
.lrt-picker-list .lrt-effort-button,.lrt-picker-list .lrt-model-cell{position:relative;isolation:isolate;overflow:hidden;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l3);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:5px 6px;color:var(--dsw-alias-label-primary);font-size:11px;line-height:16px;min-height:30px;height:30px;cursor:pointer}
.lrt-picker-list .lrt-effort-button[aria-pressed=true],.lrt-picker-list .lrt-model-cell[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-state-business-primary) 30%,transparent)}
.lrt-picker-list .lrt-model-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;padding-top:3px}
.lrt-mini-label{position:relative;z-index:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lrt-mini-orb{position:absolute;inset:0;z-index:0;border-radius:inherit;overflow:hidden;pointer-events:none}
.lrt-mini-orb::after{content:'';position:absolute;inset:0;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 48%,transparent)}
.lrt-mini-orb .lrt-card-orb{opacity:.18}
.lrt-mini-orb .lrt-card-orb::after{backdrop-filter:none}
.lrt-effort-button:hover:not(:disabled) .lrt-card-orb,.lrt-model-cell:hover:not(:disabled) .lrt-card-orb,.lrt-effort-button:focus-visible .lrt-card-orb,.lrt-model-cell:focus-visible .lrt-card-orb{opacity:.42;filter:saturate(1.2)}
.lrt-picker-list .lrt-effort-button:focus-visible,.lrt-picker-list .lrt-model-cell:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
@media(max-width:380px){.lrt-picker-list .lrt-model-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}

/* Keep header hover paint inside the rounded picker. */
.lrt-picker-dialog{overflow:hidden!important;clip-path:inset(0 round 16px)}
.lrt-picker-shell>.lrt-picker-head{overflow:hidden;isolation:isolate;border-radius:15px 15px 0 0}
.lrt-picker-head>.lrt-icon{position:relative;flex:0 0 28px;width:28px;height:28px;min-width:28px;min-height:28px;box-sizing:border-box;padding:0;margin:0;overflow:hidden;border-radius:7px;clip-path:inset(0 round 7px);box-shadow:none}
.lrt-picker-head>.lrt-icon:hover{box-shadow:none;transform:none}
.lrt-picker-head>.lrt-icon::before,.lrt-picker-head>.lrt-icon::after{display:none!important}
.lrt-card-orb{display:block;position:absolute;inset:-18%;width:136%;height:136%;border-radius:inherit;isolation:isolate;opacity:.23;pointer-events:none;background:var(--dsw-alias-bg-layer-1);animation:lrt-orb-breathe 5.5s cubic-bezier(.645,.045,.355,1) infinite;transition:opacity .3s ease,filter .3s ease;filter:saturate(.8)}
.lrt-card-orb::before,.lrt-card-orb::after,.lrt-card-orb-sheen,.lrt-card-orb-rim{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none}
.lrt-card-orb{--lrt-c1:var(--dsw-alias-state-business-primary);--lrt-c2:color-mix(in srgb,var(--dsw-alias-state-business-primary) 50%,var(--dsw-alias-label-primary));--lrt-c3:color-mix(in srgb,var(--dsw-alias-state-business-primary) 80%,var(--dsw-alias-bg-layer-1));--lrt-c4:color-mix(in srgb,var(--dsw-alias-state-business-primary) 65%,var(--dsw-alias-label-secondary))}
.lrt-card-orb::before{background:conic-gradient(from calc(var(--lrt-orb-angle)*2) at 25% 70%,var(--lrt-c3),transparent 20% 80%,var(--lrt-c3)),conic-gradient(from calc(var(--lrt-orb-angle)*2) at 45% 75%,var(--lrt-c2),transparent 30% 60%,var(--lrt-c2)),conic-gradient(from calc(var(--lrt-orb-angle)*-3) at 80% 20%,var(--lrt-c1),transparent 40% 60%,var(--lrt-c1)),conic-gradient(from calc(var(--lrt-orb-angle)*1.5) at 60% 35%,var(--lrt-c4),transparent 25% 75%,var(--lrt-c4)),conic-gradient(from calc(var(--lrt-orb-angle)*2) at 15% 5%,var(--lrt-c2),transparent 10% 90%,var(--lrt-c2)),conic-gradient(from var(--lrt-orb-angle) at 20% 80%,var(--lrt-c1),transparent 10% 90%,var(--lrt-c1)),conic-gradient(from calc(var(--lrt-orb-angle)*-2) at 85% 10%,var(--lrt-c3),transparent 20% 80%,var(--lrt-c3));filter:blur(4px) contrast(1.5) saturate(1.05);animation:lrt-orb-turn 66.666667s linear infinite}
.lrt-card-orb::after{background-image:radial-gradient(circle at center,var(--dsw-alias-bg-layer-1) .1px,transparent .1px);background-size:.2px .2px;backdrop-filter:blur(8px) contrast(3);mix-blend-mode:overlay;mask-image:radial-gradient(black 25%,transparent 75%)}
.lrt-card-orb-sheen{background:radial-gradient(circle at 30% 24%,color-mix(in srgb,var(--dsw-alias-label-primary) 32%,transparent),transparent 34%),radial-gradient(circle at 72% 80%,color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent),transparent 48%);animation:lrt-orb-drift 15s ease-in-out infinite alternate;mix-blend-mode:screen}
.lrt-card-orb-rim{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-label-primary) 16%,transparent),inset 0 7px 14px color-mix(in srgb,var(--dsw-alias-label-primary) 22%,transparent),inset 0 -8px 16px color-mix(in srgb,var(--dsw-alias-bg-layer-1) 40%,transparent)}
.lrt-card-orb::before{animation-delay:var(--lrt-orb-phase,0s);animation-direction:var(--lrt-orb-direction,normal)}
.lrt-card-orb-sheen{animation-delay:var(--lrt-orb-phase,0s)}
.lrt-card-orb{animation-delay:var(--lrt-orb-phase,0s)}
@keyframes lrt-orb-turn{to{--lrt-orb-angle:720deg}}
@keyframes lrt-orb-drift{from{transform:translate(-6%,-4%) scale(1.05)}to{transform:translate(7%,6%) scale(1.12)}}
@keyframes lrt-orb-breathe{0%,100%{transform:scale(.94)}50%{transform:scale(.9729)}}
@media(prefers-reduced-motion:reduce){.lrt-card-orb,.lrt-card-orb::before,.lrt-card-orb-sheen{animation:none!important;transition:none!important}}
.lrt-model-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;flex:none}
.lrt-model-cell{min-width:0;display:flex;align-items:center;justify-content:space-between;gap:4px;text-align:left;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);border-radius:8px;padding:7px 9px;font:inherit;font-size:12px;min-height:34px}
.lrt-model-cell>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lrt-model-cell:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.lrt-model-cell[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent)}
.lrt-model-cell .lrt-active-badge{font-size:9px;padding:0 4px}.lrt-model-cell .lrt-active-badge::before{display:none}
.lrt-model-cell:disabled,.lrt-account-tab:disabled,.lrt-effort-button:disabled{opacity:.5;cursor:default}
.lrt-efforts{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.lrt-efforts>span{margin-right:4px}.lrt-effort-button{font-size:11px;padding:3px 8px}
.lrt-compact-provider{width:100%;flex:none}
.lrt-picker-trigger{display:inline-flex;align-items:center;gap:6px;max-width:360px;min-width:0;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:12px;padding:4px 6px;border-radius:8px}
.lrt-picker-trigger:hover{background:var(--dsw-alias-interactive-bg-hover)}
.lrt-picker-trigger>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lrt-trigger-model{flex:0 1 auto;min-width:min-content}
.lrt-trigger-account{flex:0 1 auto;min-width:0;max-width:110px}
.lrt-picker-quota{flex-shrink:2;min-width:0;overflow:hidden;text-overflow:ellipsis}
.lrt-picker-quota{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.lrt-picker-dialog{box-sizing:border-box;width:min(480px,calc(100vw - 24px));max-height:min(640px,calc(100dvh - 32px));padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);overflow:hidden}
.lrt-picker-dialog::backdrop{background:color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent)}
.lrt-picker-shell{display:flex;flex-direction:column;max-height:min(638px,calc(100dvh - 34px));font-size:13px;line-height:20px}
.lrt-picker-head{display:flex;align-items:center;gap:10px;padding:10px 12px 8px}.lrt-picker-head strong{flex:1;font-size:16px}
.lrt-picker-search{margin:0 12px 8px;flex:none;box-sizing:border-box;width:calc(100% - 24px)}
.lrt-picker-shell{min-height:0;overflow:hidden;isolation:isolate}
.lrt-picker-shell>.lrt-picker-head,.lrt-picker-shell>.lrt-picker-info{flex-shrink:0;position:relative;z-index:1;background:var(--dsw-alias-bg-layer-1)}
.lrt-picker-list{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:4px 12px 12px;display:flex;flex-direction:column;gap:6px;position:relative;isolation:isolate;contain:paint;scroll-padding-block:8px}
.lrt-picker-row button:disabled{opacity:.5;cursor:default}.lrt-picker-info{padding:0 12px 8px;margin:0;font-size:11px;color:var(--dsw-alias-label-secondary)}
.lrt-picker-shell>.lrt-picker-busy{margin:4px 8px 6px;padding:7px 9px;border-inline-start:3px solid var(--dsw-alias-state-error-primary);border-radius:4px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600;line-height:1.4}
@media(max-width:420px){.lrt-picker-head{padding:12px}.lrt-picker-list{padding:0 10px 12px}.lrt-picker-trigger{max-width:230px}.lrt-picker-quota{max-width:95px;overflow:hidden;text-overflow:ellipsis}}
.lrt-picker-widget .lrt-picker-provider-tabs{display:flex;flex:1 1 auto;flex-wrap:wrap;max-width:100%}
.lrt-picker-head .lrt-picker-provider-tabs>.lrt-model-cell{padding-inline:7px;white-space:nowrap;min-width:max-content}
.lrt-picker-head .lrt-icon{font:inherit;font-size:17px}
.lrt-picker-widget .lrt-input{flex:none;box-sizing:border-box}
.lrt-picker-trigger .lrt-trigger-model{min-width:0}
.lrt-picker-widget .lrt-account-mini-card{height:auto;min-height:86px}
.lrt-picker-widget .lrt-account-mini-card[data-preview=true]{outline:1px dashed var(--dsw-alias-state-business-primary);outline-offset:-3px}
.lrt-picker-widget .lrt-account-mini-card[data-current=true]{border-color:var(--dsw-alias-state-business-primary)}
.lrt-picker-widget .lrt-picker-info{overflow-wrap:anywhere;line-height:1.35}
.lrt-picker-widget .lrt-effort-button:disabled,.lrt-picker-widget .lrt-model-cell:disabled{cursor:default}
.lrt-picker-widget .lrt-picker-list>.lrt-picker-info{padding:0 3px}
.lrt-picker-widget .lrt-provider-status{display:inline-flex;align-items:center;color:var(--dsw-alias-label-secondary);font-size:10px;gap:4px}
.lrt-provider-status::before{content:'';background:currentColor;width:6px;height:6px;border-radius:50%}
.lrt-picker-widget .lrt-provider-status[data-live=true]{color:var(--dsw-alias-state-business-primary)}
.lrt-picker-trigger[data-offline=true]{color:var(--dsw-alias-state-error-primary)}
.lrt-picker-widget button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.lrt-picker-widget .lrt-reset-menu{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;font-size:11px}
.lrt-picker-widget .lrt-reset-menu .lrt-model-cell{height:auto;min-width:110px;display:grid;line-height:16px}
.lrt-picker-widget .lrt-reset-menu [role=alert]{flex-basis:100%;overflow-wrap:anywhere;white-space:pre-line}
.lrt-picker-widget .lrt-reset-menu small,.lrt-picker-widget .lrt-option small,.lrt-picker-widget time{color:var(--dsw-alias-label-secondary);font-size:10px}
.lrt-picker-widget .lrt-option{display:flex;align-items:center;gap:7px;grid-column:1/-1;font-size:11px;color:var(--dsw-alias-label-primary);flex-wrap:wrap;cursor:pointer}
.lrt-picker-widget .lrt-option input{appearance:none;display:inline-block;width:32px;height:20px;box-sizing:border-box;padding:3px;margin:0;border:1px solid currentColor;border-radius:7px;background:var(--dsw-alias-bg-layer-1);cursor:pointer}
.lrt-picker-widget .lrt-option input:before{content:'';display:block;width:12px;height:12px;border-radius:4px;background:var(--dsw-alias-label-secondary)}
.lrt-picker-widget .lrt-option input:checked{background:var(--dsw-alias-state-business-primary)}
.lrt-picker-widget .lrt-option input:checked:before{transform:translateX(12px);background:var(--dsw-alias-bg-layer-1)}
.lrt-picker-widget .lrt-option input:disabled,.lrt-picker-widget .lrt-effort-button:disabled{opacity:.52;cursor:default}
.lrt-picker-widget .lrt-efforts .lrt-context{grid-template-columns:repeat(5,minmax(0,1fr))}
.lrt-picker-widget .lrt-context button{white-space:nowrap;font-size:10px;padding:4px 2px}
@media(max-width:460px){.lrt-picker-widget .lrt-efforts .lrt-context{grid-template-columns:repeat(3,minmax(0,1fr))}.lrt-picker-widget time{display:none}}
@media(max-width:380px){.lrt-picker-widget .lrt-picker-provider-tabs{flex-basis:100%}.lrt-picker-widget .lrt-model-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`
    const REMOTE = 'llm-remote', CHAT = 'chatgpt-session'
    const nativeId = model => model?.originalId ?? model?.id ?? ''
    const baseId = model => nativeId(model).replace(/--ctx-\d+k$/, '')
    const size = m => Number(/--ctx-(\d+)k$/.exec(nativeId(m))?.[1]) || (m?.context?.contextWindow ?? 0) / 1000
    const display = m => m.name || nativeId(m)
    const highCost = id => ['ultra', 'persistent', 'max'].includes(id)
    const findModel = (row, id) => row?.models.find(m => m.id === id)
    const primary = row => row?.limits?.find(w => w.label === '7d') ?? row?.limits?.find(w => !w.label?.includes(':')) ?? row?.limits?.[0]
    function localLimits(card) {
      if (card?.status !== 'logged-in' || card.freshness === 'stale' || !Array.isArray(card.windows)) return []
      return card.windows.filter(w => typeof w?.id === 'string' && Number.isFinite(w.usedPercent)).map(w => ({
        label: w.id.includes(':') ? w.id : w.windowDurationMins === 10080 ? '7d' : w.windowDurationMins === 300 ? '5h' : w.id,
        remaining: Math.min(100, Math.max(0, 100 - w.usedPercent)), resetAt: w.resetsAt,
      }))
    }
    const compact = label => label?.split('@')[0] || label
    function countdown(timestamp, now, t) {
      if (!Number.isFinite(timestamp)) return '—'
      const minutes = Math.max(0, Math.ceil((timestamp - now) / 60000))
      const hours = Math.floor(minutes / 60), days = Math.floor(hours / 24)
      return days ? `${days} ${t('day')} ${hours % 24} ${t('hour')}` : `${hours} ${t('hour')} ${minutes % 60} ${t('minute')}`
    }
    function quotaText(limit, now, t) {
      return `${Math.round(limit.remaining)}% · ↻ ${countdown(limit.resetAt, now, t)}`
    }
    function orb(seed) {
      return h('span', { className: 'lrt-mini-orb', 'aria-hidden': true, style: { '--lrt-orb-phase': `-${(seed * 7.13).toFixed(2)}s`, '--lrt-orb-direction': seed % 2 ? 'reverse' : 'normal' } },
        h('span', { className: 'lrt-card-orb' }, h('span', { className: 'lrt-card-orb-sheen' })))
    }
    function AccountCards({ rows, preview, selected, pick, saving, t, now, resets }) {
      return h('div', { className: 'lrt-account-mini-grid', role: 'group', 'aria-label': t('account') }, rows.map((account, i) => {
        const limits = account.limits ?? []
        const limit = primary(account)
        const title = [account.label, account.provider, account.plan, ...limits.map(l => `${l.label}: ${Math.round(l.remaining)}% · ${t('reset')} ${l.resetAt ? new Date(l.resetAt).toLocaleString() : '—'}`)].filter(Boolean).join('\n')
        return h('button', { type: 'button', key: account.id, className: 'lrt-account-mini-card', disabled: saving,
          style: { '--lrt-account-quota-fill': `${primary(account)?.remaining ?? 0}%` },
          'aria-pressed': account.id === preview, 'data-preview': account.id === preview && account.id !== selected, 'data-current': account.id === selected,
          title, 'aria-label': title, onClick: () => pick(account) }, orb(i + 11),
          h('strong', { className: 'lrt-account-mini-name' }, compact(account.label)),
          account.provider !== CHAT && h('span', null, account.provider),
          h('span', null, limit ? `${t('remaining')} ${Math.round(limit.remaining)}%` : t('noQuota')),
          limit && h('span', null, `${t('reset')} ${countdown(limit.resetAt, now, t)}`),
          resets && account.provider === CHAT && h('span', null, `${t('creditCount')}: ${resets.get(account.id)?.availableCount ?? '—'}`),
          account.id === selected && h('span', { className: 'lrt-account-mini-active' }, t('using')))
      }))
    }

    // Local ChatGPT uses the installed multi-account plugin's session binding.
    // No browser call to a local ChatGPT endpoint is needed for remote accounts.
    async function localApi(path, signal, body) {
      const response = await fetch('api/chatgpt-' + path, { signal, cache: 'no-store', credentials: 'same-origin',
        ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
      if (!response.ok) throw new Error('Local account unavailable')
      return response.json()
    }
    function useLocalAccounts(sessionId, installed, show, revision, rootChat) {
      const [local, setLocal] = useState(null)
      useEffect(() => {
        if (!installed) { setLocal(null); return }
        const c = new AbortController(), { signal } = c
        let timer
        async function read() {
          try {
            const data = await localApi('accounts?sessionId=' + encodeURIComponent(sessionId), signal)
            const accounts = data.accounts.filter(a => a.configured && (rootChat || a.id === data.sessionAccountId))
            if (!signal.aborted) setLocal(old => ({ ...old, ...data, accounts }))
            if (!show) return
            const quotas = await Promise.all(accounts.map(async a => {
              try {
                const card = await localApi('quota?accountId=' + encodeURIComponent(a.id), signal)
                const limits = localLimits(card)
                return [a.id, { limits, plan: card.planType }]
              } catch { return [a.id, {}] }
            }))
            if (!signal.aborted) setLocal(old => ({ ...old, quotas: new Map(quotas) }))
          } catch { if (!signal.aborted) setLocal({ failed: true, accounts: [] }) }
          finally { if (show && !signal.aborted) timer = setTimeout(read, 60000) }
        }
        void read()
        return () => { c.abort(); clearTimeout(timer) }
      }, [sessionId, installed, show, revision, rootChat])
      return local
    }

    function useCredits(rows, nonce, revision, flow) {
      const signature = JSON.stringify(rows.filter(a => a.provider === CHAT).map(a => a.id))
      const [list, setList] = useState(new Map())
      useEffect(() => {
        setList(new Map())
        if (!nonce) return
        const controller = new AbortController()
        const { signal } = controller
        let timer
        async function read(ids) {
          while (ids.length && !signal.aborted && !flow.current) {
            const accountId = ids.shift()
            let result = null
            try {
              const value = await request('', signal, {action:'resets',accountId}, nonce)
              if (value?.accountId === accountId && Number.isSafeInteger(value.availableCount) && Array.isArray(value.credits)) result = value
            } catch { /* Older gateways do not support reset credits. */ }
            if (!signal.aborted && !flow.current) setList(old => new Map(old).set(accountId, result))
          }
        }
        async function poll() {
          if (signal.aborted) return
          if (flow.current) { timer = setTimeout(poll, 5000); return }
          const ids = JSON.parse(signature)
          if (!ids.length) return
          // List tokens live for two minutes. Never replay a reset action here.
          await Promise.all([read(ids),read(ids)])
          if (!signal.aborted) timer = setTimeout(poll, flow.current ? 5000 : 90000)
        }
        void poll()
        return () => { controller.abort(); clearTimeout(timer) }
      }, [signature, nonce, revision])
      return list
    }

    const resetToken = token => typeof token === 'string' && /^[a-f0-9]{64}$/i.test(token)
    function ResetMenu({ account, credits, nonce, t, disabled, update, lock, warn, flow }) {
      const [step, setStep] = useState(null), [message, setMessage] = useState('')
      const active = useRef(null), pending = useRef(false), alive = useRef(false)
      const cancelButton = useRef(null), armed = useRef(false)
      const accountId = account.id
      const post = (action, token) => request('', undefined, {action:'reset',accountId,confirmation:{action,token}}, nonce)
      const drop = token => { if (resetToken(token)) void post('cancel',token).catch(()=>{}) }
      function clear() {
        drop(active.current?.confirmation)
        active.current = null; armed.current = false; flow.current = false; setStep(null)
      }
      useEffect(() => {
        alive.current = true
        return () => { alive.current = false; drop(active.current?.confirmation); active.current = null; if (!pending.current) flow.current = false }
      }, [])
      useEffect(() => {
        armed.current = false
        if (!step) return
        cancelButton.current?.focus({ preventScroll:true })
        const timer = setTimeout(()=>{
          if (active.current !== step || pending.current) return
          clear(); setMessage('resetFailed'); update()
        }, Math.max(0, step.expiresAt-Date.now()))
        return () => clearTimeout(timer)
      }, [step])
      async function change(action, credit) {
        if (disabled || pending.current || !alive.current) return
        if (action === 'begin') {
          if (step || !credits?.credits.includes(credit) || !resetToken(credit.confirmation) || (credit.expiresAt && !(Date.parse(credit.expiresAt) > Date.now()))) return
        } else if (!armed.current || !step || step !== active.current || step.expiresAt <= Date.now() || step.stage !== (action === 'advance' ? 1 : 2)) return
        const consume = action === 'consume'
        armed.current = false; pending.current = true; active.current = null; flow.current = true
        setStep(null); setMessage(''); lock(true)
        try {
          const result = await post(action, action === 'begin' ? credit.confirmation : step.confirmation)
          if (!alive.current) { if (!consume) drop(result?.confirmation); else warn(); return }
          if (result?.accountId !== accountId) throw Error()
          if (consume) {
            const outcomes = {reset:'resetDone',nothing_to_reset:'nothing',already_redeemed:'noCredit',no_credit:'noCredit'}
            setMessage(Object.hasOwn(outcomes,result.outcome) ? outcomes[result.outcome] : 'unknown')
          } else {
            if (!resetToken(result.confirmation) || result.stage !== (action === 'begin' ? 1 : 2) || !Number.isFinite(result.expiresAt) || result.expiresAt <= Date.now()) throw Error()
            active.current = {...result,credit,label:account.label}
            setStep(active.current)
          }
        } catch { if (alive.current) setMessage(consume ? 'unknown' : 'resetFailed'); else if (consume) warn() }
        finally {
          pending.current = false; lock(false)
          // A lost response must not trigger another consume. Refresh read-only data only.
          if (!active.current) { flow.current = false; update() }
        }
      }
      function arm(e) {
        armed.current = e.type === 'pointerdown' ? e.button === 0 && e.detail < 2 : !e.repeat && ['Enter',' '].includes(e.key)
      }
      const expiry = credit => credit.expiresAt ? `${t('until')} ${new Date(credit.expiresAt).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}` : t('noExpiry')
      if (!message && !step && !pending.current && !credits?.credits?.length) return null
      return h('div', {className:'lrt-reset-menu',role:'group','aria-label':t('full'),'aria-busy':pending.current},
        message && h('span',{role:'alert'},t(message)), pending.current && progress(),
        message && h('button',{type:'button',className:'lrt-model-cell',disabled,onClick:()=>{setMessage('');update()}},t('refresh')),
        step ? h(React.Fragment,{key:step.stage},
          h('span',{role:'alert'},`${step.label} · ${expiry(step.credit)}\n${t(step.stage === 1 ? 'first':'final')}`),
          h('button',{type:'button',ref:cancelButton,className:'lrt-model-cell',onClick:()=>{clear();update()}},t('cancel')),
          h('button',{type:'button',className:'lrt-model-cell',disabled,onPointerDown:arm,onKeyDown:arm,onPointerCancel:()=>{armed.current=false},onBlur:()=>{armed.current=false},
            onClick:()=>change(step.stage === 1 ? 'advance':'consume',step.credit)},t(step.stage === 1 ? 'next':'spend')))
        : !pending.current && !message && credits?.credits?.map((credit,i)=>h('button',{key:i,type:'button',className:'lrt-model-cell',
          disabled: disabled || !resetToken(credit.confirmation) || !!(credit.expiresAt && !(Date.parse(credit.expiresAt) > Date.now())),
          onClick:()=>change('begin',credit)},h('strong',null,t('full')),h('small',null,expiry(credit)))))
    }

    function useMenu(open, trigger, dialog, setOpen, resetBusy) {
      React.useLayoutEffect(() => {
        if (!open) return
        const el = dialog.current, anchor = trigger.current
        if (!el || !anchor) return
        const doc = el.ownerDocument, win = doc.defaultView
        const place = () => {
          const box = anchor.getBoundingClientRect(), above = box.top - 15, below = win.innerHeight - box.bottom - 15
          const width = Math.min(440, win.innerWidth - 16), height = Math.min(770, win.innerHeight - 16, Math.max(220, above, below))
          el.style.setProperty('--lrt-widget-height', `${height}px`)
          el.style.width = width + 'px'
          el.style.left = Math.max(8, Math.min(box.left, win.innerWidth - width - 8)) + 'px'
          const top = above >= below ? box.top - el.offsetHeight - 7 : box.bottom + 7
          el.style.top = Math.max(8, Math.min(top, win.innerHeight - el.offsetHeight - 8)) + 'px'
        }
        if (el.showPopover) el.showPopover(); else el.show()
        place(); el.focus({ preventScroll: true })
        const outside = e => { if (!resetBusy.current && !el.contains(e.target) && !anchor.contains(e.target)) setOpen(false) }
        const key = e => { if (e.key === 'Escape') { e.preventDefault(); if (!resetBusy.current) { setOpen(false); anchor.focus() } } }
        const observer = new ResizeObserver(place)
        observer.observe(el); observer.observe(anchor)
        win.addEventListener('resize', place); doc.addEventListener('scroll', place, true)
        doc.addEventListener('pointerdown', outside); doc.addEventListener('keydown', key)
        return () => {
          observer.disconnect(); win.removeEventListener('resize', place); doc.removeEventListener('scroll', place, true)
          doc.removeEventListener('pointerdown', outside); doc.removeEventListener('keydown', key)
          if (el.hidePopover && el.matches(':popover-open')) el.hidePopover()
          if (el.open) el.close()
        }
      }, [open])
    }
    function option(label, checked, onChange, disabled, hint) {
      return h('label', {className:'lrt-option'}, h('input',{type:'checkbox',role:'switch','aria-checked':checked,checked,disabled,onChange}),
        h('span',null,label),hint && h('small',null,hint))
    }
    // The single model slot replaces the stock menu (and Multi-Account's menu).
    // Their child slots are not ours to declare. Both services here belong to
    // the local DSH; no Team state or settings travel to the Gateway.
    function teamServices(ctx) {
      const listeners = new Set(), services = new Map()
      let snapshot = null, form
      function publish() {
        const modern = services.get('remote:agentTeams')
        const service = modern ?? services.get('remote.agentTeams')
        const settings = modern ? form : undefined // 0.3 has a static default
        if (snapshot?.service === service && snapshot?.form === settings) return
        snapshot = service ? { service, form: settings } : null
        for (const fn of listeners) fn()
      }
      for (const key of ['remote:agentTeams', 'remote.agentTeams']) {
        ctx.inject([key], scope => {
          // Cordis 4.3 can satisfy both names with the same provider.
          if (key === 'remote.agentTeams' && scope.get('remote:agentTeams')) return
          scope.effect(() => {
            const service = scope.get(key)
            if (typeof service?.setEnabled !== 'function') return
            services.set(key, service); publish()
            return () => { if (services.get(key) === service) { services.delete(key); publish() } }
          }, 'LLM remote: local team service')
        })
      }
      ctx.inject(['remote:agentTeams', 'configForms'], scope => {
        scope.effect(() => {
          const current = scope.configForms.get('agent-team')
          if (!current?.subscribe || !current.getSnapshot || !current.mutate) return
          form = current; publish()
          return () => { if (form === current) { form = undefined; publish() } }
        }, 'LLM remote: team preference')
      })
      return { read: () => snapshot, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
    }
    function TeamDefault({ form, t, disabled, save }) {
      const subscribe = React.useCallback(fn => form.subscribe(fn), [form])
      const state = useSyncExternalStore(subscribe, () => form.getSnapshot())
      if (state.status !== 'ready' || typeof state.value?.defaultEnabled !== 'boolean') return null
      const editable = state.writable === true && Number.isSafeInteger(state.revision)
      return option(t('teamDefault'), state.value.defaultEnabled, e => {
        if (editable && !disabled) saveDefaultTeam(form, state, e.target.checked, save)
      }, disabled || !editable)
    }
    function saveDefaultTeam(form, state, value, save) {
      if (form.getSnapshot() !== state || value === state.value.defaultEnabled) return
      return save(() => form.mutate([{ op:'set', path:['defaultEnabled'], value }], state.revision))
    }
    function useTeamActions({ teams, team, sessionId, useSession, useSessions, useAccess, useProjection, t, blocked, inFlight, setSaving, setError }) {
      const root = useSession(s => s.subagent === null && !s.removed && s.openState === 'open')
      const child = useSessions(s => s.byId[sessionId]?.origin === 'subagent')
      const access = useAccess('agentTeams/setEnabled')
      const enabled = useProjection('agentTeam', v => v?.enabled)
      const used = useProjection('modelSelection', v => v && v.lastUsed !== null)
      if (!sessionId || !root || child || access !== true || typeof enabled !== 'boolean') return null
      const disabled = blocked || typeof used !== 'boolean'
      async function save(write) {
        if (disabled || inFlight.current || teams.read() !== team) return
        inFlight.current = true; setSaving(true); setError('')
        try { if (await write() !== true) setError('teamFailed') }
        catch { setError('teamFailed') }
        finally { inFlight.current = false; setSaving(false) }
      }
      function toggle(value) {
        if (disabled || inFlight.current || value === enabled) return
        if (!value && used && !window.confirm(t('teamConfirm'))) return
        return save(async () => (await team.service.setEnabled(sessionId, value))?.ok === true)
      }
      return { enabled, disabled, toggle, save }
    }
    function TeamControls(props) {
      const actions = useTeamActions(props)
      if (!actions) return null
      const { team, t } = props, { enabled, disabled, toggle, save } = actions
      return h(React.Fragment, null, option(t('teamHere'), enabled, e => toggle(e.target.checked), disabled),
        team.form && h(TeamDefault, { form:team.form, t, disabled, save }))
    }
    const supports = (m, effort) => m?.reasoning?.efforts?.some(l => l.id === effort)
    // Legacy worker defaults carry their effort in a routing alias. Resolve it
    // for display only; never change the session's stored route when rendering.
    function pickerSelection(current) {
      const alias = current?.provider === REMOTE && /^(remote-[a-f0-9]{64})--agent-effort-([a-zA-Z0-9_-]{1,64})$/.exec(current.model)
      return { id: alias ? alias[1] : current?.model, effort: current?.reasoningEffort ?? (alias ? alias[2] : undefined) }
    }
    const modelRank = m => ({'gpt-6.3-astra':0,'gpt-6.2-sol':1,'gpt-6.2-astra':2})[baseId(m)] ?? 3
    function Picker({ t, directory, sessionId, useSession, locked, useDocumentPortal, teams, useProjection, useSessions, useAccess }) {
      const team = useSyncExternalStore(teams.subscribe, teams.read)
      const teamActive = useProjection?.('agentTeam', v => v?.enabled === true)
      const state = useSyncExternalStore(directory.store.subscribe, directory.store.getSnapshot, directory.store.getSnapshot)
      const { current, groups } = state
      const { id: selectedId, effort: currentEffort } = pickerSelection(current)
      const child = useSession(s => s.subagent !== null)
      const listedChild = useSessions?.(s => s.byId[sessionId]?.origin === 'subagent')
      const rootChat = !child && !listedChild
      const Portal = useDocumentPortal()
      const busy = useSession(s => s.running || s.awaitingFirstTurn || s.pendingSubmissions.length > 0 || s.removed || (s.subagent && s.subagent.mode !== 'continuable')) || !!locked
      const trigger = useRef(null), dialog = useRef(null), inFlight = useRef(false)
      const [open, setOpen] = useState(false), [tab, setTab] = useState('other')
      const [query, setQuery] = useState(''), [preview, setPreview] = useState(null)
      const [error, setError] = useState(''), [saving, setSaving] = useState(false)
      const [revision, bump] = React.useReducer(n => n + 1, 0), [now, setNow] = useState(Date.now)
      const remote = current?.provider === REMOTE
      const localGroup = groups.find(g => g.id === CHAT)
      const local = useLocalAccounts(sessionId, !!localGroup, open && tab === 'chat', revision, rootChat)
      const selectedKey=remote ? selectedId : undefined
      const { data, loading, refresh, refreshCatalog, savedDefault, savedPatch } = useSnapshot(open && tab === 'remote', false, remote || open, selectedKey)
      const [draft, setDraft] = useState(null), [menuRevision, redraw] = React.useReducer(n=>n+1,0)
      const previous = useRef(new Map()), resetBusy = useRef(false), resetFlow = useRef(false)
      const online = data?.state === 'connected'
      // Continuable workers may change models on their current account, but
      // their picker must not suggest a different account if the binding drops.
      const accounts = online ? data.accounts ?? [] : []
      const remotes = rootChat ? accounts : accounts.filter(a => remote && findModel(a, selectedKey))
      const slots = (local?.accounts ?? []).filter(a => rootChat || a.id === local.sessionAccountId)
        .map(a => ({ ...a, ...local.quotas?.get(a.id), provider: CHAT, models: localGroup?.models ?? [] }))
      const others = groups.filter(g => g.id !== REMOTE && g.id !== CHAT && g.models.length)
      const showLocal = !!localGroup && (slots.length > 0 || current?.provider === CHAT || local?.failed)
      const selectedRemote = remote ? remotes.find(row => findModel(row, selectedKey)) : undefined
      const searchInfo=selectedRemote?.provider===CHAT && data?.search ? searchState(data.search,selectedRemote) : null
      const badge=searchInfo && `GPT Search: ${searchInfo.on?'ON':'OFF'}`
      const localSelection = slots.find(a => a.id === local?.sessionAccountId)
      const selected = remote ? selectedRemote : current?.provider === CHAT ? localSelection : undefined
      const known = findModel(groups.find(g => g.id === current?.provider), selectedId)
      const activeModel = findModel(selected, selectedId) ?? known
      const unavailable = remote ? (!online || data?.catalogError || (data?.accounts ? !selectedRemote : state.routable === false))
        : !!current && (state.routable === false || (current.provider === CHAT && !!local && !localSelection))
      const quota = primary(selected)
      const modelTitle = activeModel ? display(activeModel) : t('model')
      const shortTitle = [modelTitle, currentEffort].filter(Boolean).join(' · ')
      const recovering=!!data?.recovery || data?.state==='restarting'
      const availability=remote && recovering ? t('checking') : t('unavailable')
      const title = [remote ? t('remote') : t('local'), shortTitle, selected?.label, badge, teamActive && t('teamActive'), unavailable && availability].filter(Boolean).join(' · ')
      const rows = tab === 'remote' ? remotes : tab === 'chat' ? slots : others
      const activeId = tab === 'other' ? current?.provider : tab === 'chat' ? localSelection?.id : selectedRemote?.id
      const row = rows.find(a => a.id === (preview ?? activeId)) ?? (preview ? undefined : rows[0])
      const provider = tab === 'other' ? row?.id : tab === 'chat' ? CHAT : REMOTE
      const rowActive = row && provider === current?.provider && row.id === activeId
      const models = (row?.models ?? []).filter(m => (nativeId(m) === baseId(m) || !row.models.some(x => nativeId(x) === baseId(m))) &&
        display(m).toLowerCase().includes(query.trim().toLowerCase()))
      const remoteTab = tab === 'remote', chat = row?.provider === CHAT
      const credits = useCredits(remotes, open && remoteTab && online ? data.nonce : null, revision, resetFlow)
      if (chat) models.sort((a,b)=>modelRank(a)-modelRank(b))
      const active = rowActive && findModel(row,selectedId)
      const pending = !active && draft?.account === row?.id && draft?.provider === provider ? draft : null
      const model = active || (chat && (findModel(row,pending?.model) ?? models[0]))
      const variants = model ? row.models.filter(m => baseId(m) === baseId(model)).sort((a,b) => size(a) - size(b)) : []
      const levels = model?.reasoning?.efforts ?? []
      const previewEffort = !highCost(currentEffort) && supports(model,currentEffort) ? currentEffort : undefined
      const selectedEffort = (active ? currentEffort : pending?.effort ?? previewEffort) ?? model?.reasoning?.defaultEffort
      const persistent = chat && selectedEffort === 'persistent'
      const buttons = chat ? levels.filter(l => l.id !== 'persistent') : levels
      const scope = JSON.stringify([provider,row?.id,baseId(model)])
      const restore = [previous.current.get(scope),model?.reasoning?.defaultEffort,'medium',...buttons.map(l=>l.id)].find(id=>id && !highCost(id) && supports(model,id))
      const blocked = !!busy || saving || state.status === 'selecting'
      const load = () => directory.load().catch(() => setError('failed'))
      useEffect(() => { void load() }, [directory, open])
      useEffect(() => {
        if (!open && !quota) return
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), 30000)
        return () => clearInterval(timer)
      }, [open, !!quota])
      useMenu(open, trigger, dialog, setOpen, resetBusy)
      function switchTab(next) {
        setTab(next); setQuery(''); setPreview(null); setDraft(null); setError('')
      }
      function toggle() {
        if (resetBusy.current) return
        if (!open) switchTab(remote ? 'remote' : current?.provider === CHAT && showLocal ? 'chat' : 'other')
        setOpen(!open)
      }
      async function saveDefault(choice) {
        try {
          const value = await request('', undefined, {action:'default',defaultModel:choice}, data.nonce)
          if (choice ? ['provider','model','accountId','reasoningEffort'].some(k=>value.defaultModel?.[k] !== choice[k]) : value.defaultModel !== null) throw Error()
          savedDefault(value.defaultModel)
        } catch { setError('defaultFailed'); refresh() }
      }
      async function toggleDefault() {
        if (!rootChat || inFlight.current || !data?.nonce || (!data.defaultModel && (!current || unavailable))) return
        inFlight.current = true; setSaving(true); setError('')
        try {
          await saveDefault(data.defaultModel ? null : {provider:current.provider,model:current.model,
            ...(current.reasoningEffort && {reasoningEffort:current.reasoningEffort}), ...(current.provider === CHAT && {accountId:localSelection?.id})})
        } finally { inFlight.current = false; setSaving(false) }
      }
      function configure(target, effort, contextChange = false) {
        if (blocked || !target || !row || (effort && !supports(target,effort))) { setError('mismatch'); return }
        if (effort === 'persistent' && !persistent) previous.current.set(scope,selectedEffort)
        if (active) return choose(target,row,effort)
        setError('')
        setDraft({provider,account:row.id,model:target.id,effort,context:contextChange || pending?.context})
      }
      function applyModel(target) {
        if (active && baseId(active) === baseId(target)) return
        if (pending?.context && nativeId(model) !== baseId(model)) {
          target = row.models.find(v => baseId(v) === baseId(target) && size(v) === size(model))
        }
        if (!target || (pending?.effort && !supports(target,pending.effort))) { setError('mismatch'); return }
        void choose(target,row,pending?.effort)
      }
      async function choose(target, account = row, effort) {
        if (blocked || inFlight.current || !target || !account || !provider || !findModel(account, target.id)) return
        if (provider === REMOTE && !online) return
        if (effort && !supports(target,effort)) { setError('mismatch'); return }
        const preferred = currentEffort
        const retain = !highCost(preferred) && supports(target,preferred)
        const reasoningEffort = effort ?? (retain ? preferred : target.reasoning?.defaultEffort)
        if (highCost(reasoningEffort) && !(active && account.id === row.id && baseId(active) === baseId(target) && currentEffort === reasoningEffort)
          && !window.confirm(t(reasoningEffort === 'persistent' ? 'persistentCost' : 'cost'))) return
        inFlight.current = true; setSaving(true); setError('')
        let binding = false, bound = false
        const oldId = local?.sessionAccountId
        const getBinding = () => localApi('accounts?sessionId=' + encodeURIComponent(sessionId))
        const bind = accountId => localApi('accounts', undefined, { action: 'select', sessionId, accountId })
        const unchanged = () => {
          const { current: latest, pending } = directory.store.getSnapshot()
          return !pending && latest?.model === current?.model && latest?.provider === current?.provider && latest?.reasoningEffort === current?.reasoningEffort
        }
        try {
          if (!unchanged()) throw new Error()
          if (provider === CHAT) {
            // The local plugin owns session bindings. Never pass a gateway ID.
            if (!account.configured || !slots.some(a => a.id === account.id)) throw new Error()
            if (account.id !== oldId && current?.provider === CHAT && (highCost(preferred) || /--ctx-\d+k$/.test(current.model))) throw new Error('restricted')
            if ((await getBinding()).sessionAccountId !== oldId || !unchanged()) throw new Error('binding')
            if (account.id !== oldId) {
              binding = true
              bound = (await bind(account.id)).sessionAccountId === account.id
              if (!bound || !unchanged()) throw new Error('binding')
            }
          }
          const choice = { provider, model: target.id, ...(reasoningEffort ? { reasoningEffort } : {}) }
          const result = await directory.select(choice)
          if (!result.ok) throw new Error()
          setPreview(account.id); setDraft(null)
          if (rootChat && data?.defaultModel) await saveDefault({...choice,...(provider === CHAT && {accountId:account.id})})
        } catch (e) {
          // There is no atomic two-service selection or unbind API. Compensate
          // only a confirmed change that another window has not superseded.
          let restored = false
          if (bound && oldId && unchanged()) {
            try {
              const latest = await getBinding()
              if (latest.sessionAccountId === account.id && unchanged()) restored = (await bind(oldId)).sessionAccountId === oldId
            } catch { /* Keep explicit warning when restoration is uncertain. */ }
          }
          setError((binding || e?.message === 'binding') && !restored ? 'binding' : e?.message === 'restricted' ? 'restricted' : 'failed')
        } finally { if (provider === CHAT) bump(); inFlight.current = false; setSaving(false) }
      }
      function pick(account) {
        setPreview(account.id); setQuery(''); setDraft(null); setError('')
        // A click can switch accounts immediately only when the exact underlying
        // provider + model is present. Otherwise it is a preview until model click.
        if (busy || current?.provider !== provider || !selected || selected.provider !== account.provider || selected.id === account.id || highCost(currentEffort)) return
        const exact = account.models.find(m => nativeId(m) === nativeId(activeModel))
        if (exact) void choose(exact, account)
      }
      const cell = (key, label, active, onClick, index, effort = false, disabled = false) => h('button', {
        key, type: 'button', className: effort ? 'lrt-effort-button' : 'lrt-model-cell', title: label,
        'aria-pressed': active, disabled: blocked || disabled, onClick,
      }, orb(index + 1), h('span', { className: 'lrt-mini-label' }, label))
      const tabButton = (id, label) => h('button', { type: 'button', className: 'lrt-model-cell', 'aria-pressed': tab === id,
        disabled: saving, onClick: () => switchTab(id) }, label)
      const info = (message, role = 'status') => h('p', { className: 'lrt-picker-info', role }, message)
      const lockReset = value => { inFlight.current = resetBusy.current = value; setSaving(value) }
      return h(React.Fragment, null,
        h('style', null, pickerCss),
        h('button', { ref: trigger, type: 'button', className: 'lrt-picker-trigger', title, 'aria-label': title, onClick: toggle,
          disabled: !!locked, 'aria-haspopup': 'dialog', 'aria-expanded': open, 'data-offline': !!unavailable && !(remote && recovering) },
          teamActive && h('small',{title:t('teamActive'),style:{color:accent}},'Team'),
          h('span', { className: 'lrt-trigger-model' }, remote && '☁ ', shortTitle),
          selected && h('span', { className: 'lrt-trigger-account' }, '· ' + compact(selected.label)),
          badge && h('small',{style:{whiteSpace:'nowrap',color:searchInfo.on?accent:'inherit'}},badge),
          (quota || unavailable) && h('small', { className:'lrt-picker-quota' }, unavailable ? availability : quotaText(quota, now, t)), ' ▾'),
        open && h(Portal, null, h('dialog', { ref: dialog, popover: 'manual', tabIndex: -1, className: 'lrt-picker-dialog lrt-picker-widget',
          'aria-modal': false, 'aria-label': t('model'), onCancel: e => resetBusy.current ? e.preventDefault() : setOpen(false) },
          h('div', { className: 'lrt-picker-shell' },
            h('header', { className: 'lrt-picker-head' },
              h('div', { className: 'lrt-picker-provider-tabs', role: 'group', 'aria-label': t('provider') },
                showLocal && tabButton('chat', 'ChatGPT'), tabButton('other', t('other')), tabButton('remote', t('remote'))),
              remoteTab && !!data?.updatedAt && h('time',{title:`${t('updated')}: ${new Date(data.updatedAt).toLocaleString()}`},new Date(data.updatedAt).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})),
              h('button', { className: 'lrt-icon', type: 'button', disabled: saving, 'aria-label': t('refresh'), title: t('refresh'),
                onClick: () => { setError(''); redraw(); refreshCatalog(); bump(); void load() } }, '↻'),
              h('button', { className: 'lrt-icon', type: 'button', disabled:resetBusy.current, 'aria-label': t('close'), title: t('close'),
                onClick: () => { setOpen(false); trigger.current?.focus() } }, '×')),
            tab === 'other' && h('input', { className: 'lrt-input lrt-picker-search', value: query, placeholder: t('search'), 'aria-label': t('search'), onChange: e => setQuery(e.target.value) }),
            busy && h('p',{className:'lrt-picker-info lrt-picker-busy',role:'status'},t('busy')), error && info(t(error), 'alert'),
            (saving || (remoteTab && loading) || state.status === 'loading') && progress(),
            h('div', { className: 'lrt-picker-list' },
              remoteTab && h(Recovery,{data,t}),
              remoteTab && !online && (!recovering || data?.state==='login') && h('div', { className: 'lrt-provider-status', role: 'status' }, data ? t(data.state) : loading ? t('starting') : t('reload'), ` · ${t('setup')}`),
              remoteTab && h(Activity,{data,t}),
              remoteTab && !recovering && data?.catalogError && info(t('catalogError'), 'alert'),
              remoteTab && !recovering && online && !loading && !data.catalogError && !remotes.length && info(t('empty')),
              tab === 'chat' && local?.failed && info(t('failed'), 'alert'),
              tab === 'other' && rows.length > 0 && h('select', { className: 'lrt-input lrt-compact-provider', value: row?.id ?? '', disabled: saving,
                'aria-label': t('provider'), onChange: e => { setPreview(e.target.value); setQuery(''); setError('') } },
                !row && h('option', { value: '', disabled: true }, t('provider')),
                rows.map(g => h('option', { key: g.id, value: g.id }, `${g.name || g.id} · ${t('local')}`))),
              tab !== 'other' && rows.length > 0 && h(AccountCards, { rows, preview: row?.id, selected: selected?.id, pick, saving, t, now, resets:remoteTab ? credits : null }),
              remoteTab && rowActive && rootChat && searchInfo && h('details',{key:`search:${sessionId}:${current.model}:${data.nonce}:${row.search?.binding}`,open:!searchInfo.on||undefined},
                h('summary',{style:{cursor:'pointer',fontSize:13,padding:'6px 0'}},badge,' · ',
                  searchInfo.storageError?t('sr'+searchInfo.storageError):!data.search.enabled?t('searchEnable'):
                  !searchInfo.pinned?t('srNOT_PINNED'):searchInfo.on?t('searchTest'):t('sr'+searchInfo.support)),
                h(SearchPanel,{data,t,sessionId,model:current.model,account:selectedRemote,busy:blocked,setBusy:lockReset,savedPatch})),
              remoteTab && chat && h(ResetMenu,{key:JSON.stringify([row.id,row.label,data.nonce,menuRevision]),account:row,credits:credits.get(row.id),nonce:data.nonce,t,flow:resetFlow,
                disabled:saving || state.status === 'selecting' || !!locked, update:()=>{refreshCatalog();bump()},lock:lockReset,warn:()=>setError('unknown')}),
              row && !active && tab !== 'other' && info(t('preview')),
              (levels.length > 0 || variants.length > 1 || persistent) && h('div', { className: 'lrt-efforts', role: 'group', 'aria-label': t('effort'), 'data-six': buttons.length === 6 },
                buttons.map((level, index) => cell(level.id, level.id, selectedEffort === level.id, () => configure(model,level.id), index, true,persistent)),
                chat && (persistent || supports(model,'persistent')) && option(t('persistent'),persistent,()=>configure(model,persistent ? restore : 'persistent'),blocked || (persistent && !restore),t('more')),
                variants.length > 1 && h('div', { className: 'lrt-context', role: 'group', 'aria-label': t('context') }, h('span', null, t('context')),
                  variants.map((v, index) => cell(v.id, [size(v) ? `${size(v)}k` : '', nativeId(v) === baseId(v) && t('standard')].filter(Boolean).join(' · '),
                    model.id === v.id, () => configure(v,active ? currentEffort : pending?.effort,true), index + 7, true)),h('small',null,t('bigger')))),
              models.length > 0 && h('div', { className: 'lrt-model-grid' }, models.map((m, index) => cell(m.id, display(m), !!model && baseId(model) === baseId(m), () => applyModel(m), index))),
              (row || tab === 'other') && !models.length && state.status !== 'loading' && info(t('none')),
              team && useAccess && useSessions && useProjection && h(TeamControls, { teams, team, sessionId, useSession, useSessions, useAccess, useProjection, t, blocked, inFlight, setSaving, setError }),
              rootChat && data && Object.hasOwn(data,'defaultModel') && option(t('newChats'),!!data.defaultModel,toggleDefault,
                 !data.nonce || saving || state.status === 'selecting' || (!data.defaultModel && (!active || unavailable || (current.provider === CHAT && !localSelection)))))))))
    }
    return {
      inject: ['slots', 'locale', 'modelDirectories'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, copy), 'LLM remote: locale')
        const t = ctx.locale.bind(ns)
        const teams = teamServices(ctx)
        ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: ns, locale: ns, order: 43, label: () => t('title') }, () => h(Settings, { t })))
        ctx.slots.inject('conversation.input.model', () => ctx.slots.register({ name: 'conversation.input.model', priority: -110, locale: ns },
          props => h(Picker, { ...props, key: props.sessionId, t, teams, directory: ctx.modelDirectories.directoryFor(props.sessionId) })))
      },
    }
  },
})
