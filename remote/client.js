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
        agents: 'Субагенты', agentsHint: 'Общий выбор для новых независимых субагентов, если ведущий не указал модель. Не меняет основной чат, уже запущенных агентов и ответвления (fork).',
        autoAgents: 'Аккаунт текущего чата', autoHint: 'В удалённом ChatGPT новые независимые субагенты остаются на аккаунте чата даже при исчерпании квоты. Ведущий выбирает доступный уровень Sol (low, medium, high, xhigh) или Astra high для диагностики. Persistent автоматически не включается.',
        manualAgents: 'Общие настройки DSH', autoScope: 'Общие настройки действуют в локальных чатах и у других провайдеров. В удалённом ChatGPT они не меняют аккаунт. Ограничения DSH сохраняются.',
        manualHint: 'Автовыбор выключен. Общие правила DSH действуют во всех чатах и могут направить субагента на другой аккаунт.',
        autoOff: 'Выключить режим «Аккаунт текущего чата» для всех удалённых чатов ChatGPT? Общие настройки DSH смогут выбирать другой аккаунт.',
        ticketWhere: 'Для разового выбора или отмены откройте в чате меню моделей → Удалённые модели → Следующий субагент.',
        ticketTitle: 'Следующий субагент', ticketAction: 'Назначить один раз', ticketActive: 'Назначено до', ticketCancel: 'Отменить назначение',
        ticketHint: 'На следующую попытку запуска subagent в этом чате, даже при ошибке. Действует 2 минуты. При параллельном запуске заменит выбор ведущего только для первого вызова. Не для fork или workflow. Если в DSH включён список разрешённых моделей, пара должна быть в нём.',
        ticketConfirm: 'Подтвердить разовое назначение?', ticketError: 'Не удалось подтвердить операцию. Проверьте текущее назначение и разрешения DSH.',
        agentDefault: 'По умолчанию', agentAccount: 'Удалённый аккаунт', agentModel: 'Модель и контекст', agentEffort: 'Как у модели',
        agentNone: 'Не задано в туннеле', agentSave: 'Сохранить по умолчанию', agentOff: 'Убрать выбор по умолчанию',
        agentAllowed: 'Явный выбор ведущим агентом', agentAllow: 'Разрешить ведущему', agentRemove: 'Убрать',
        agentExplain: 'Добавление пары включит явный выбор во всех чатах. Ведущий сможет выбирать только разрешённые в DSH пары «аккаунт + модель» и любые их уровни рассуждений, в том числе с повышенным расходом.',
        agentLimit: 'Достигнут лимит в 64 пары. Сначала уберите ненужную пару.', agentDuplicate: 'Уже разрешено',
        agentClear: 'Сбросить ручные настройки туннеля', agentConfirm: 'Убрать модель по умолчанию и все разрешения субагентов, заданные в туннеле?',
        agentsConflict: 'Настройки субагентов в DSH изменились. Обновите страницу и проверьте выбор.',
        agentsFailed: 'Сохранение не подтверждено. Обновите настройки и проверьте доступность выбранной модели.',
        agentsOffline: 'Для выбора модели подключите шлюз. Отключить настройки туннеля можно без подключения.',
        agentsUnavailable: 'Настройки субагентов в DSH недоступны.',
        newChats: 'По умолчанию для новых чатов', defaultFailed: 'Не удалось сохранить модель для новых чатов.',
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
        agents: 'Subagents', agentsHint: 'Shared default for new independent subagents unless the lead specifies a model. Does not change the main chat, existing agents or forks.',
        autoAgents: 'Use the current chat account', autoHint: 'New independent subagents in remote ChatGPT stay on the chat account even when quota runs out. The lead chooses an available Sol effort (low, medium, high, xhigh) or Astra high for diagnostics. Persistent is never automatic.',
        manualAgents: 'Shared DSH settings', autoScope: 'Shared settings apply to local chats and other providers. They do not switch remote ChatGPT accounts. DSH restrictions still apply.',
        manualHint: 'Automatic selection is off. Shared DSH rules apply to all chats and may use a different account.',
        autoOff: 'Disable chat account inheritance for all remote ChatGPT chats? Shared DSH settings may use a different account.',
        ticketWhere: 'To assign or cancel a one-time choice, open the chat model menu → Remote models → Next subagent.',
        ticketTitle: 'Next subagent', ticketAction: 'Assign once', ticketActive: 'Assigned until', ticketCancel: 'Cancel assignment',
        ticketHint: 'For the next subagent launch attempt in this chat, even if it fails. Valid for 2 minutes. Overrides the lead’s choice only for the first parallel call (not fork or workflow). If the DSH allowlist is enabled, the pair must be on it.',
        ticketConfirm: 'Confirm one-time assignment?', ticketError: 'Could not confirm the change. Check the current assignment and DSH permissions.',
        agentDefault: 'Default', agentAccount: 'Remote account', agentModel: 'Model and context', agentEffort: 'Model default',
        agentNone: 'Not set by the tunnel', agentSave: 'Save as default', agentOff: 'Remove default',
        agentAllowed: 'Explicit choices for the lead agent', agentAllow: 'Allow for lead', agentRemove: 'Remove',
        agentExplain: 'Adding a pair enables explicit selection in all chats. The lead can choose only account and model pairs allowed in DSH, with any of their supported reasoning efforts, including high-cost modes.',
        agentLimit: '64 pairs allowed. Remove one before adding another.', agentDuplicate: 'Already allowed',
        agentClear: 'Reset manual tunnel settings', agentConfirm: 'Remove the default model and all subagent permissions set by the tunnel?',
        agentsConflict: 'DSH subagent settings have changed. Reload the page and review the selection.',
        agentsFailed: 'Save not confirmed. Refresh settings and verify the selected model is available.',
        agentsOffline: 'Connect the gateway to choose a model. Tunnel settings can be disabled while offline.',
        agentsUnavailable: 'DSH subagent settings are unavailable.',
        newChats: 'Default for new chats', defaultFailed: 'Could not save the default for new chats.',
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
        agents: '子智能体', agentsHint: '新建独立子智能体的通用默认模型，除非主智能体另行指定。不更改主会话、已启动的智能体或分支（fork）。',
        autoAgents: '使用当前会话的账号', autoHint: '远程 ChatGPT 的新独立子智能体会使用当前会话的账号，即使额度耗尽也不自动切换。主智能体根据可用性选择 Sol（low、medium、high、xhigh）或用 Astra high 进行诊断。不自动启用 Persistent。',
        manualAgents: 'DSH 通用设置', autoScope: '通用设置适用于本地会话和其他提供商，不会切换远程 ChatGPT 的账号。DSH 限制仍然有效。',
        manualHint: '已关闭自动选择。所有会话都遵循 DSH 通用规则，可能使用其他账号。',
        autoOff: '要为所有远程 ChatGPT 会话关闭账号继承吗？DSH 通用设置可能会使用其他账号。',
        ticketWhere: '如需指定或取消一次性选择，请打开会话模型菜单 → 远程模型 → 下一个子智能体。',
        ticketTitle: '下一个子智能体', ticketAction: '指定一次', ticketActive: '有效至', ticketCancel: '取消指定',
        ticketHint: '仅用于当前会话中下一次尝试启动 subagent，即使失败也会消耗。有效期 2 分钟。并行启动时仅覆盖首次调用的模型选择（不含 fork 和 workflow）。如果已开启 DSH 允许列表，则账号和模型必须在列表中。',
        ticketConfirm: '确认本次指定吗？', ticketError: '无法确认更改。请检查当前指定和 DSH 权限。',
        agentDefault: '默认模型', agentAccount: '远程账号', agentModel: '模型和上下文', agentEffort: '模型默认值',
        agentNone: '隧道未设置', agentSave: '保存为默认模型', agentOff: '移除默认模型',
        agentAllowed: '允许主智能体显式选择', agentAllow: '允许主智能体选择', agentRemove: '移除',
        agentExplain: '添加组合会在所有会话中启用显式选择。主智能体只能选择 DSH 允许的账号和模型组合，可使用任意受支持的推理强度，包括高消耗模式。',
        agentLimit: '最多允许 64 个组合，请先移除一个。', agentDuplicate: '已允许',
        agentClear: '重置隧道手动设置', agentConfirm: '移除隧道设置的默认模型和所有子智能体授权？',
        agentsConflict: 'DSH 子智能体设置已更改。请重新加载页面并检查选择。',
        agentsFailed: '未确认保存。请刷新设置并检查所选模型是否可用。',
        agentsOffline: '连接网关后可选择模型。离线时仍可停用隧道设置。',
        agentsUnavailable: 'DSH 子智能体设置不可用。',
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
      if (!response.ok) throw new Error(result.error)
      return result
    }

    // Closed pickers request only status, retaining the last quota snapshot for
    // the same connection. Never keep a catalog after switching gateways.
    function useSnapshot(open, settings, watch = false, sessionId, selectedKey) {
      const [data, setData] = useState(null), [revision, refresh] = React.useReducer(n => n + 1, 0)
      const [loading, setLoading] = useState(true)
      const catalogSeen = useRef(null)
      useEffect(() => {
        const controller = new AbortController()
        let timer, nextCatalog=0, catalogJob, recovering=false
        const scoped=query=>sessionId ? `${query}${query?'&':'?'}sessionId=${encodeURIComponent(sessionId)}` : query
        // Never block the status poll on a slow catalog. Only merge catalog
        // fields into the same live activation; a late response cannot restore
        // old accounts or overwrite newer preflight and ticket information.
        async function fetchCatalog(nonce,force) {
          const job=catalogJob=new AbortController()
          try {
            const result=await request(scoped(force?'?accounts&refresh':'?accounts'),AbortSignal.any([job.signal,AbortSignal.timeout(60000)]))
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
            const result=await request(scoped(''),AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]))
            if (controller.signal.aborted) return
            const connected=result.state==='connected', pending=!!result.recovery || result.state==='restarting'
            frequent ||= !!result.ticket || pending
            if (!connected || (activation && activation!==result.nonce) || (recovering && !pending)) invalidateCatalog()
            activation=result.nonce; recovering=pending
            setData(old=>!settings && connected && old?.nonce===result.nonce
              ? {...result,accounts:old.accounts,catalogError:old.catalogError,updatedAt:old.updatedAt} : {...result,updatedAt:null})
            if (!settings && watch && connected && !catalogJob && Date.now()>=nextCatalog &&
                (open || catalogSeen.current!==result.nonce)) void fetchCatalog(result.nonce,open && first)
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
      }, [open, settings, watch, revision, sessionId, selectedKey])
      function savedPatch(patch) {
        setData(old => old && old.nonce === data?.nonce ? {...old,...patch} : old)
        refresh()
      }
      return { data, loading, refresh, savedPatch, savedDefault:defaultModel=>savedPatch({defaultModel}), savedAgents:agentPolicy=>savedPatch({agentPolicy}) }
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

    const agentModelLabel = m => [display(m),size(m) ? `${size(m)}k` : ''].filter(Boolean).join(' · ')
    const agentAccountLabel = a => `${a.label} · ${a.provider}`
    function agentSelect(label,value,change,options,disabled,placeholder,optional=false) {
      return h('label',{style:{...stack,gap:4}},label,h('select',{value,disabled,style:{...field,minWidth:0,width:'100%'},onChange:e=>change(e.target.value)},
        h('option',{value:'',disabled:!optional},placeholder), options.map(([key,text])=>h('option',{key,value:key},text))))
    }
    function AgentSettings(props) {
      const {t,data,busy,setBusy,onRefresh,savedPatch}=props
      const {autoAgents,nonce}=data
      const [feedback,notify]=useState(''), [expanded,expand]=useState(false)
      const writing=useRef(null)
      useEffect(()=>()=>{writing.current?.abort()},[])
      async function change(enabled) {
        if (busy || writing.current || !nonce || (!enabled && !window.confirm(t('autoOff')))) return
        const c=writing.current=new AbortController()
        setBusy(true); notify('')
        try {
          const result=await request('',c.signal,{action:'autoAgents',enabled},nonce)
          if (c.signal.aborted) return
          if (result.autoAgents!==enabled) throw Error()
          savedPatch({autoAgents:enabled}); notify('saved'); expand(false)
        } catch { if(!c.signal.aborted){ notify('agentsFailed'); onRefresh() } }
        finally { writing.current=null; setBusy(false) }
      }
      const manual=data.agentPolicy ? h(ManualAgentSettings,props) : h('div',{style:muted},t('agentsUnavailable'))
      return h('section',{style:{...stack,borderTop:border,paddingTop:14},'aria-label':t('agents')},
        h('h3',{style:{fontSize:15,margin:0}},t('agents')),
        typeof autoAgents==='boolean' && h(React.Fragment,null,
          h('label',{style:row},h('input',{type:'checkbox',role:'switch',checked:autoAgents,disabled:busy||!nonce,onChange:e=>change(e.target.checked)}),h('strong',null,t('autoAgents'))),
          h('div',{style:muted},t(autoAgents?'autoHint':'manualHint')),
          autoAgents && h('div',null,t('ticketWhere')),
          feedback==='saved' ? h('span',{role:'status'},t('saved')) : feedback && alert(t(feedback))),
        autoAgents ? h('details',{onToggle:e=>expand(e.currentTarget.open)},
          h('summary',{style:{cursor:'pointer',paddingBlock:4}},t('manualAgents')),
          expanded && h('div',{style:stack},h('span',{style:muted},t('autoScope')),manual)) : manual)
    }
    function ManualAgentSettings({ t, data, busy, onSaved, onRefresh, setBusy }) {
      const { nonce, agentPolicy:policy } = data
      const online = data.state === 'connected'
      const [catalog,setCatalog] = useState(null), [revision,reload] = React.useReducer(n=>n+1,0)
      const [selection,select] = useState(null), [feedback,notify] = useState('')
      const [saving,setSaving] = useState(false), writing = useRef(null)
      useEffect(()=>()=>{ writing.current?.abort() },[])
      useEffect(()=>{
        setCatalog(null)
        if (!online) return
        const c=new AbortController()
        request(revision ? '?accounts&refresh' : '?accounts',c.signal).then(result=>{
          if (c.signal.aborted) return
          if (result.nonce !== nonce || result.state!=='connected' || !Array.isArray(result.accounts) || result.catalogError) throw Error()
          setCatalog(result.accounts.filter(a=>a.models?.length))
        }).catch(()=>{if(!c.signal.aborted) setCatalog(false)})
        return ()=>c.abort()
      },[nonce,online,revision])
      const loading=online && catalog===null, rows=online && catalog || []
      const {defaultModel,allowed}=policy
      const locate=id=>rows.find(a=>findModel(a,id))
      function description(route) {
        if (!route) return t('agentNone')
        const a=locate(route.model), m=findModel(a,route.model)
        return [a ? agentAccountLabel(a) : `${t('unavailable')} · …${route.model.slice(-10)}`,m && agentModelLabel(m), route.reasoningEffort].filter(Boolean).join(' · ')
      }
      const draft=selection?.revision===policy.revision ? selection : null
      const account=draft ? rows.find(a=>a.id===draft.accountId) : locate(defaultModel?.model)
      const model=findModel(account,draft ? draft.model : defaultModel?.model)
      const effort=(draft ? draft.effort : defaultModel?.reasoningEffort) || ''
      const models=[...(account?.models??[])].sort((a,b)=>modelRank(a)-modelRank(b) || baseId(a).localeCompare(baseId(b)) || size(a)-size(b))
      const efforts=model?.reasoning?.efforts ?? []
      const invalidEffort=!!effort && !supports(model,effort)
      const chosen=model && {provider:REMOTE,model:model.id}
      const duplicate=chosen && allowed.some(r=>r.model===chosen.model)
      const alreadyDefault=chosen && chosen.model===defaultModel?.model && effort===(defaultModel?.reasoningEffort||'')
      const blocked=busy || saving || !nonce, readOnly=blocked || !!policy.conflict, locked=readOnly || !online || loading
      const hasSettings=!!defaultModel || allowed.length>0
      function choose(accountId,model='',effort='') {
        notify(''); select({revision:policy.revision,accountId,model,effort})
      }
      async function save(nextDefault,nextAllowed,clear=false) {
        const removing=(!nextDefault || nextDefault===defaultModel) && nextAllowed.every(route=>allowed.includes(route))
        if (blocked || writing.current || (!clear && (removing ? readOnly : locked))) return
        if (clear && !window.confirm(t('agentConfirm'))) return
        if (!clear && nextDefault!==defaultModel) {
          const cost=nextDefault && (nextDefault.reasoningEffort || model?.reasoning?.defaultEffort)
          if (highCost(cost) && !window.confirm(t(cost==='persistent'?'persistentCost':'cost'))) return
        }
        const c=writing.current=new AbortController()
        setSaving(true); setBusy(true); notify('')
        try {
          const agentPolicy={defaultModel:nextDefault,allowed:nextAllowed,revision:policy.revision}
          const result=await request('',c.signal,{action:'agents',agentPolicy},nonce)
          if (c.signal.aborted) return
          if (!Array.isArray(result.agentPolicy?.allowed) || typeof result.agentPolicy.revision!=='string') throw Error()
          select(!clear && draft ? {...draft,revision:result.agentPolicy.revision} : null)
          onSaved(result.agentPolicy); notify('saved')
        } catch { if(!c.signal.aborted){ notify('agentsFailed'); onRefresh() } }
        finally { writing.current=null; if(!c.signal.aborted) setSaving(false); setBusy(false) }
      }
      function fieldSelect(label,value,change,options,disabled,placeholder,optional=false) {
        return agentSelect(t(label),value,change,options,locked||disabled,placeholder,optional)
      }
      const line={...row,justifyContent:'space-between'}, item={flex:'1 1 200px',minWidth:0}
      const refresh=()=>{notify('');reload();onRefresh()}
      return h('div',{style:stack},
        h('div',{style:line},h('span',{style:{...muted,...item}},t('agentsHint')),button(t('refresh'),refresh,blocked||loading)),
        policy.conflict && alert(t('agentsConflict')),
        !online && h('span',{style:muted},t('agentsOffline')),
        (loading || saving) && progress(), online && catalog===false && alert(t('catalogError')),
        online && Array.isArray(catalog) && !rows.length && h('span',null,t('empty')),
        h('div',{style:{...line,border,borderRadius:10,padding:10}},
          h('div',{style:item},h('strong',null,t('agentDefault')),h('div',null,description(defaultModel))),
          defaultModel && button(t('agentOff'),()=>save(null,allowed),readOnly)),
        rows.length>0 && h(React.Fragment,null,
          h('div',{style:{...stack,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,180px),1fr))'}},
            fieldSelect('agentAccount',account?.id??'',id=>choose(id),rows.map(a=>[a.id,agentAccountLabel(a)]),false,'—'),
            fieldSelect('agentModel',model?.id??'',id=>choose(account.id,id),models.map(m=>[m.id,agentModelLabel(m)]),!account,t('model')),
            fieldSelect('effort',effort,id=>choose(account.id,model.id,id),[...(invalidEffort ? [[effort,`${effort} · ${t('unavailable')}`]] : []),...efforts.map(e=>[e.id,e.name||e.id])],!model||(!efforts.length && !invalidEffort),t('agentEffort'),true)),
          invalidEffort && alert(t('mismatch')),
          model && baseId(model)!==nativeId(model) && h('span',{style:muted},t('bigger')),
          highCost(effort||model?.reasoning?.defaultEffort) && h('span',{style:muted},t('more')),
          h('div',{style:row},button(t('agentSave'),()=>save({...chosen,...(effort && {reasoningEffort:effort})},allowed),locked||!chosen||invalidEffort||alreadyDefault,true))),
        h('strong',null,t('agentAllowed')),h('span',{style:muted},t('agentExplain')),
        rows.length>0 && h('div',{style:row},button(t(duplicate?'agentDuplicate':'agentAllow'),()=>save(defaultModel,[...allowed,chosen]),locked||!chosen||duplicate||allowed.length>=64)),
        allowed.length>=64 && h('span',{style:muted},t('agentLimit')),
        allowed.map(route=>h('div',{key:route.model,style:line},h('span',{style:item},description(route)),
          button(t('agentRemove'),()=>save(defaultModel,allowed.filter(r=>r.model!==route.model)),readOnly))),
        hasSettings && h('div',{style:row},button(t('agentClear'),()=>save(null,[],true),blocked)),
        feedback==='saved' ? h('span',{role:'status'},t('saved')) : feedback && alert(t(feedback)))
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

    function Settings({ t }) {
      const { data, loading, refresh, savedDefault, savedAgents, savedPatch } = useSnapshot(false, true)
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
          h('label', { style: row }, h('input', { type: 'checkbox', disabled: saving, checked: current.enabled, onChange: e => change({ enabled: e.target.checked }) }), t('enabled')),
          data?.defaultModel && h('label', { style: row }, h('input', { type: 'checkbox', disabled: saving || agentBusy, checked:true, onChange:clearDefault }), t('newChats')),
          h('label', { style: stack }, t('peer'), h('input', { style: field, autoComplete: 'off', disabled: saving, value: current.peer, placeholder: '100.64.0.1', onChange: e => change({ peer: e.target.value }) })),
          h('div', { style: muted }, t('help')),
          h('div', { style: row }, button(t('save'), save, saving || agentBusy || !draft || !data, true), feedback === 'saved' && h('span', { role: 'status' }, t('saved'))),
          feedback && feedback !== 'saved' && alert(t(feedback))),
        data && h(AgentSettings,{key:data.nonce,data,t,busy:saving||agentBusy,setBusy:setAgentBusy,onSaved:savedAgents,onRefresh:refresh,savedPatch}),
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
    const primary = row => row?.limits?.find(w => w.label === '7d') ?? row?.limits?.[0]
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
        const title = [account.label, account.provider, account.plan, ...limits.map(l => `${Math.round(l.remaining)}% · ${t('reset')} ${l.resetAt ? new Date(l.resetAt).toLocaleString() : '—'}`)].filter(Boolean).join('\n')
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
    function useLocalAccounts(sessionId, installed, show, revision) {
      const [local, setLocal] = useState(null)
      useEffect(() => {
        if (!installed) { setLocal(null); return }
        const c = new AbortController(), { signal } = c
        let timer
        async function read() {
          try {
            const data = await localApi('accounts?sessionId=' + encodeURIComponent(sessionId), signal)
            const accounts = data.accounts.filter(a => a.configured)
            if (!signal.aborted) setLocal(old => ({ ...old, ...data, accounts }))
            if (!show) return
            const quotas = await Promise.all(accounts.map(async a => {
              try {
                const card = await localApi('quota?accountId=' + encodeURIComponent(a.id), signal)
                const limits = card.freshness === 'stale' ? [] : (card.windows ?? []).filter(w => Number.isFinite(w.usedPercent)).map(w => ({
                  label: w.windowDurationMins === 10080 ? '7d' : w.windowDurationMins === 300 ? '5h' : w.id,
                  remaining: Math.min(100, Math.max(0, 100 - w.usedPercent)), resetAt: w.resetsAt,
                }))
                return [a.id, { limits, plan: card.planType }]
              } catch { return [a.id, {}] }
            }))
            if (!signal.aborted) setLocal(old => ({ ...old, quotas: new Map(quotas) }))
          } catch { if (!signal.aborted) setLocal({ failed: true, accounts: [] }) }
          finally { if (show && !signal.aborted) timer = setTimeout(read, 60000) }
        }
        void read()
        return () => { c.abort(); clearTimeout(timer) }
      }, [sessionId, installed, show, revision])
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
      return h('label', {className:'lrt-option'}, h('input',{type:'checkbox',role:'switch',checked,disabled,onChange}),
        h('span',null,label),hint && h('small',null,hint))
    }
    const supports = (m, effort) => m?.reasoning?.efforts?.some(l => l.id === effort)
    const modelRank = m => ({'gpt-6.3-astra':0,'gpt-6.2-sol':1,'gpt-6.2-astra':2})[baseId(m)] ?? 3
    const ticketAccount=(accounts,a)=>accounts.filter(b=>b.label===a.label).length>1 ? `${a.label} · …${a.id.slice(-8)}` : a.label
    function ticketDescription(ticket,rows,t) {
      const a=rows.find(r=>findModel(r,ticket.model)), m=findModel(a,ticket.model)
      return [t('ticketTitle'),a && ticketAccount(rows,a),m ? agentModelLabel(m) : `${t('unavailable')} · …${ticket.model.slice(-10)}`,
        ticket.reasoningEffort,`${t('ticketActive')} ${new Date(ticket.expiresAt).toLocaleTimeString()}`].filter(Boolean).join(' · ')
    }
    function NextAgent({ t, sessionId, parentModel, selected, rows, data, savedPatch, refresh, disabled, lock, description }) {
      const {ticket,nonce}=data
      const [draft,setDraft]=useState(null), [error,setError]=useState(false)
      const writing=useRef(null)
      useEffect(()=>()=>{writing.current?.abort()},[])
      const accounts=rows.filter(a=>a.provider===CHAT && a.models?.length)
      const account=ticket ? accounts.find(a=>findModel(a,ticket.model)) : draft ? accounts.find(a=>a.id===draft.id) : selected
      const model=findModel(account,ticket?.model ?? draft?.model ?? parentModel?.split('--agent-effort-')[0])
      const models=[...(account?.models??[])].sort((a,b)=>modelRank(a)-modelRank(b)||baseId(a).localeCompare(baseId(b))||size(a)-size(b))
      const efforts=model?.reasoning?.efforts ?? []
      const effort=ticket ? ticket.reasoningEffort : draft?.effort ?? model?.reasoning?.defaultEffort
      const invalid=!effort || !supports(model,effort)
      const accountName=a=>ticketAccount(accounts,a)
      const label=[account && accountName(account),model ? agentModelLabel(model) : `${t('unavailable')} · …${ticket?.model?.slice(-10)}`,effort].filter(Boolean).join(' · ')
      const blocked=disabled || !nonce || !!writing.current
      function choose(id,model='',effort) { setDraft({id,model,effort}); setError(false) }
      async function change() {
        if (blocked || writing.current || (!ticket && (!model || invalid))) return
        const warning=highCost(effort) && t(effort==='persistent'?'persistentCost':'cost')
        if (!ticket && !window.confirm([t('ticketConfirm'),label,t('ticketHint'),warning].filter(Boolean).join('\n\n'))) return
        const body=ticket ? {action:'ticket',sessionId,model:null,expiresAt:ticket.expiresAt}
          : {action:'ticket',sessionId,parentModel,model:model.id,...(effort && {reasoningEffort:effort})}
        const c=writing.current=new AbortController()
        lock(true);setError(false)
        try {
          const {ticket:next}=await request('',c.signal,body,nonce)
          if (c.signal.aborted) return
          if (ticket ? next!==null : !next || !Number.isFinite(next.expiresAt) || ['sessionId','parentModel','model','reasoningEffort'].some(k=>next[k]!==body[k])) throw Error()
          setDraft(null);savedPatch({ticket:next})
        } catch { if(!c.signal.aborted){ setError(true);refresh() } }
        finally { writing.current=null;lock(false) }
      }
      if (ticket) return h('div',{style:{...row,flex:'none',padding:'6px 12px',borderBottom:border,fontSize:12}},
        h('strong',{role:'status',title:description,style:{color:accent,flex:'1 1 190px',minWidth:0,overflowWrap:'anywhere',maxHeight:80,overflow:'auto'}},description),
        button(t('ticketCancel'),change,blocked,true),error && alert(t('ticketError')))
      return h('details',{style:{flex:'none',minWidth:0,borderTop:border,paddingBlock:4}},
        h('summary',{style:{cursor:'pointer',paddingBlock:4}},t('ticketTitle')),
        h('div',{style:{...stack,gap:7,paddingBlock:4}},
          h('span',{style:{...muted,fontSize:12}},t('ticketHint')),
          h(React.Fragment,null,
            agentSelect(t('agentAccount'),account?.id??'',id=>choose(id),accounts.map(a=>[a.id,accountName(a)]),blocked,'—'),
            agentSelect(t('agentModel'),model?.id??'',id=>choose(account.id,id),models.map(m=>[m.id,agentModelLabel(m)]),blocked||!account,t('model')),
            efforts.length>0 && agentSelect(t('effort'),supports(model,effort)?effort:'',id=>choose(account.id,model.id,id),efforts.map(e=>[e.id,e.name||e.id]),blocked,t('effort')),
            model && !efforts.length && h('small',null,t('mismatch')),
            model && nativeId(model)!==baseId(model) && h('small',null,t('bigger')),
            highCost(effort) && h('small',null,t('more'))),
          button(t('ticketAction'),change,blocked||!model||invalid,true),
          error && alert(t('ticketError'))))
    }
    function Picker({ t, directory, sessionId, useSession, locked, useDocumentPortal }) {
      const state = useSyncExternalStore(directory.store.subscribe, directory.store.getSnapshot, directory.store.getSnapshot)
      const { current, groups } = state
      const Portal = useDocumentPortal()
      const busy = useSession(s => s.running || s.awaitingFirstTurn || s.pendingSubmissions.length > 0 || s.removed || (s.subagent && s.subagent.mode !== 'continuable')) || !!locked
      const trigger = useRef(null), dialog = useRef(null), inFlight = useRef(false)
      const [open, setOpen] = useState(false), [tab, setTab] = useState('other')
      const [query, setQuery] = useState(''), [preview, setPreview] = useState(null)
      const [error, setError] = useState(''), [saving, setSaving] = useState(false)
      const [revision, bump] = React.useReducer(n => n + 1, 0), [now, setNow] = useState(Date.now)
      const remote = current?.provider === REMOTE
      const localGroup = groups.find(g => g.id === CHAT)
      const local = useLocalAccounts(sessionId, !!localGroup, open && tab === 'chat', revision)
      const selectedKey=remote ? current.model?.split('--agent-effort-')[0] : undefined
      const { data, loading, refresh, savedDefault, savedPatch } = useSnapshot(open && tab === 'remote', false, remote || open, sessionId, selectedKey)
      const [draft, setDraft] = useState(null), [menuRevision, redraw] = React.useReducer(n=>n+1,0)
      const previous = useRef(new Map()), resetBusy = useRef(false), resetFlow = useRef(false)
      const online = data?.state === 'connected'
      const remotes = online ? data.accounts ?? [] : []
      const slots = (local?.accounts ?? []).map(a => ({ ...a, ...local.quotas?.get(a.id), provider: CHAT, models: localGroup?.models ?? [] }))
      const others = groups.filter(g => g.id !== REMOTE && g.id !== CHAT && g.models.length)
      const showLocal = !!localGroup && (slots.length > 0 || current?.provider === CHAT || local?.failed)
      const selectedRemote = remote ? remotes.find(row => findModel(row, selectedKey)) : undefined
      const chatAccount = remote && remotes.find(a=>a.provider===CHAT && findModel(a,current.model?.split('--agent-effort-')[0]))
      const localSelection = slots.find(a => a.id === local?.sessionAccountId)
      const selected = remote ? selectedRemote : current?.provider === CHAT ? localSelection : undefined
      const known = findModel(groups.find(g => g.id === current?.provider), current?.model)
      const activeModel = findModel(selected, current?.model) ?? known
      const unavailable = remote ? (!online || data?.catalogError || (data?.accounts ? !selectedRemote : state.routable === false))
        : !!current && (state.routable === false || (current.provider === CHAT && !!local && !localSelection))
      const quota = primary(selected)
      const modelTitle = activeModel ? display(activeModel) : t('model')
      const shortTitle = [modelTitle, current?.reasoningEffort].filter(Boolean).join(' · ')
      const assignment = data?.autoAgents && sessionId && data.ticket?.sessionId===sessionId && ticketDescription(data.ticket,remotes,t)
      const recovering=!!data?.recovery || data?.state==='restarting'
      const availability=remote && recovering ? t('checking') : t('unavailable')
      const title = [remote ? t('remote') : t('local'), shortTitle, selected?.label, unavailable && availability, assignment].filter(Boolean).join(' · ')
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
      const active = rowActive && findModel(row,current.model)
      const pending = !active && draft?.account === row?.id && draft?.provider === provider ? draft : null
      const model = active || (chat && (findModel(row,pending?.model) ?? models[0]))
      const variants = model ? row.models.filter(m => baseId(m) === baseId(model)).sort((a,b) => size(a) - size(b)) : []
      const levels = model?.reasoning?.efforts ?? []
      const previewEffort = !highCost(current?.reasoningEffort) && supports(model,current?.reasoningEffort) ? current.reasoningEffort : undefined
      const selectedEffort = (active ? current.reasoningEffort : pending?.effort ?? previewEffort) ?? model?.reasoning?.defaultEffort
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
        if (inFlight.current || !data?.nonce || (!data.defaultModel && (!current || unavailable))) return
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
        const preferred = current?.reasoningEffort
        const retain = !highCost(preferred) && supports(target,preferred)
        const reasoningEffort = effort ?? (retain ? preferred : target.reasoning?.defaultEffort)
        if (highCost(reasoningEffort) && !(active && account.id === row.id && baseId(active) === baseId(target) && current.reasoningEffort === reasoningEffort)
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
          if (data?.defaultModel) await saveDefault({...choice,...(provider === CHAT && {accountId:account.id})})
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
        if (busy || current?.provider !== provider || !selected || selected.provider !== account.provider || selected.id === account.id || highCost(current?.reasoningEffort)) return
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
      const nextAgent=open && data?.autoAgents && sessionId && (assignment || (remoteTab && chatAccount && !data.ticket)) &&
        h(NextAgent,{key:JSON.stringify([sessionId,current?.model,data.nonce]),t,sessionId,parentModel:current?.model,selected:chatAccount,
          rows:remotes,data,savedPatch,refresh,description:assignment,disabled:saving||!!locked||state.status==='selecting'||(!data.ticket&&loading),lock:lockReset})
      return h(React.Fragment, null,
        h('style', null, pickerCss),
        h('button', { ref: trigger, type: 'button', className: 'lrt-picker-trigger', title, 'aria-label': title, onClick: toggle,
          disabled: !!locked, 'aria-haspopup': 'dialog', 'aria-expanded': open, 'data-offline': !!unavailable && !(remote && recovering) },
          assignment && h('strong',{'aria-hidden':true,style:{flex:'none',border:`1px solid ${accent}`,color:accent,borderRadius:6,padding:'0 4px'}},'1×'),
          h('span', { className: 'lrt-trigger-model' }, remote && '☁ ', shortTitle),
          selected && h('span', { className: 'lrt-trigger-account' }, '· ' + compact(selected.label)),
          (quota || unavailable) && h('small', { className:'lrt-picker-quota' }, unavailable ? availability : quotaText(quota, now, t)), ' ▾'),
        open && h(Portal, null, h('dialog', { ref: dialog, popover: 'manual', tabIndex: -1, className: 'lrt-picker-dialog lrt-picker-widget',
          'aria-modal': false, 'aria-label': t('model'), onCancel: e => resetBusy.current ? e.preventDefault() : setOpen(false) },
          h('div', { className: 'lrt-picker-shell' },
            h('header', { className: 'lrt-picker-head' },
              h('div', { className: 'lrt-picker-provider-tabs', role: 'group', 'aria-label': t('provider') },
                showLocal && tabButton('chat', 'ChatGPT'), tabButton('other', t('other')), tabButton('remote', t('remote'))),
              remoteTab && !!data?.updatedAt && h('time',{title:`${t('updated')}: ${new Date(data.updatedAt).toLocaleString()}`},new Date(data.updatedAt).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})),
              h('button', { className: 'lrt-icon', type: 'button', disabled: saving, 'aria-label': t('refresh'), title: t('refresh'),
                onClick: () => { setError(''); redraw(); refresh(); bump(); void load() } }, '↻'),
              h('button', { className: 'lrt-icon', type: 'button', disabled:resetBusy.current, 'aria-label': t('close'), title: t('close'),
                onClick: () => { setOpen(false); trigger.current?.focus() } }, '×')),
            assignment && nextAgent,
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
              remoteTab && chat && h(ResetMenu,{key:JSON.stringify([row.id,row.label,data.nonce,menuRevision]),account:row,credits:credits.get(row.id),nonce:data.nonce,t,flow:resetFlow,
                disabled:saving || state.status === 'selecting' || !!locked, update:()=>{refresh();bump()},lock:lockReset,warn:()=>setError('unknown')}),
              row && !active && tab !== 'other' && info(t('preview')),
              (levels.length > 0 || variants.length > 1 || persistent) && h('div', { className: 'lrt-efforts', role: 'group', 'aria-label': t('effort'), 'data-six': buttons.length === 6 },
                buttons.map((level, index) => cell(level.id, level.id, selectedEffort === level.id, () => configure(model,level.id), index, true,persistent)),
                chat && (persistent || supports(model,'persistent')) && option(t('persistent'),persistent,()=>configure(model,persistent ? restore : 'persistent'),blocked || (persistent && !restore),t('more')),
                variants.length > 1 && h('div', { className: 'lrt-context', role: 'group', 'aria-label': t('context') }, h('span', null, t('context')),
                  variants.map((v, index) => cell(v.id, [size(v) ? `${size(v)}k` : '', nativeId(v) === baseId(v) && t('standard')].filter(Boolean).join(' · '),
                    model.id === v.id, () => configure(v,active ? current.reasoningEffort : pending?.effort,true), index + 7, true)),h('small',null,t('bigger')))),
              models.length > 0 && h('div', { className: 'lrt-model-grid' }, models.map((m, index) => cell(m.id, display(m), !!model && baseId(model) === baseId(m), () => applyModel(m), index))),
              (row || tab === 'other') && !models.length && state.status !== 'loading' && info(t('none')),
              !assignment && nextAgent,
              data && Object.hasOwn(data,'defaultModel') && option(t('newChats'),!!data.defaultModel,toggleDefault,
                 !data.nonce || saving || state.status === 'selecting' || (!data.defaultModel && (!active || unavailable || (current.provider === CHAT && !localSelection)))))))))
    }
    return {
      inject: ['slots', 'locale', 'modelDirectories'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, copy), 'LLM remote: locale')
        const t = ctx.locale.bind(ns)
        ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: ns, locale: ns, order: 43, label: () => t('title') }, () => h(Settings, { t })))
        ctx.slots.inject('conversation.input.model', () => ctx.slots.register({ name: 'conversation.input.model', priority: -110, locale: ns },
          props => h(Picker, { ...props, key: props.sessionId, t, directory: ctx.modelDirectories.directoryFor(props.sessionId) })))
      },
    }
  },
})
