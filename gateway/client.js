window.__ModuleLoader__.load({
  id: 'dsh-llm-gateway',
  factory(require) {
    const { createElement: h, useState, useEffect, useSyncExternalStore } = require('react')
    const id = 'dsh-llm-gateway'
    const ru = {
      binding:'Привязка слота',adapter:'Поисковый адаптер',proof:'Подтверждение поиска',
      searchTitle:'Поиск ChatGPT через туннель',searchOff:'Поиск по слоту недоступен. Проверьте, включён ли ChatGPT Multi-Account 0.5.20 или новее с chatgptSlotSearch v1.',
      searchHint:'Укажите адрес клиента, отметьте проверенные слоты и включите поиск. Он расходует квоту ChatGPT. После смены адреса или привязки подтвердите слоты заново.',searchCount:'Источников',
      title: 'LLM · Шлюз', enabled: 'Включить шлюз Tailscale',
      consent: 'Включайте только с разрешения владельца сети. Домашний клиент сможет отправлять запросы от имени ваших аккаунтов и расходовать их лимиты.',
      ip: 'IPv4 шлюза для домашнего клиента', peer: 'IPv4 домашнего клиента в Tailscale',
      hint: 'Оставьте поле пустым для регистрации без доступа к моделям. Затем сверьте адрес с настройками «LLM · Клиент» и сохраните его здесь.',
      providers: 'Дополнительные ID провайдеров через запятую',
      available: 'Выберите провайдеров из DSH или введите ID вручную',
      unavailable: 'Не удалось получить список провайдеров. Можно ввести ID вручную.',
      default: 'ChatGPT Multi-account доступен автоматически, если настроен. Для доступа только к нему оставьте поле пустым. Не вводите API-ключи.',
      loading: 'Загрузка…', starting: 'Запуск…', login: 'Нужна авторизация', signIn: 'Войти в Tailscale',
      ready: 'Шлюз готов', connected: 'Клиент подключён', disconnected: 'Нет связи с клиентом',
      restarting:'Перезапуск сетевого модуля', restartAt:'Запуск в',
      running: 'Активные запросы', capacity: 'Лимит одновременных запросов',
      results:'С запуска шлюза', ok:'Успешные ответы', failed:'Неудачные попытки', recovered:'Из них восстановлены',
      aborted:'Отмены', offloads:'Запросы на выгрузку старых изображений',
      legacyDiagnostics:'Эта версия шлюза не различает ошибки, отмены и выгрузки в счётчиках.',
      recentErrors:'Последние неудачные попытки (до 32, только в памяти)',
      recentOffloads:'Последние запросы на выгрузку (до 32, только в памяти)',
      offloadInfo:'Штатная выгрузка убирает старые изображения из контекста запроса. Она не удаляет файлы.',
      offloadImages:'Изображений к выгрузке',
      recoveredAt:'Позже тот же шаг успешно завершился', partial:'До сбоя поступили данные потока', retryAfter:'Рекомендованная пауза перед повтором',
      TRANSPORT:'Сбой соединения рабочего ПК с провайдером модели; это не обязательно сбой Tailscale.',
      TIMEOUT:'На рабочем ПК истекло время ожидания ответа провайдера модели.',
      CATALOG_TIMEOUT:'Рабочий ПК не дождался ответа каталога ChatGPT при проверке доступности модели.',
      CATALOG_NETWORK:'Рабочий ПК не смог подключиться к каталогу ChatGPT и проверить доступность модели.',
      RATE_LIMIT:'Провайдер временно ограничил частоту запросов. Подождите перед повторной попыткой.',
      messages:'сообщений', images:'изображений', size:'МиБ', seconds:'с', provider:'провайдер', media:'проверка модели', attachments:'вложения', request:'запрос', delivery:'ответ',
      closed: 'Шлюз остановлен', disabled: 'Шлюз выключен', error: 'Ошибка шлюза',
      save: 'Сохранить', saved: 'Сохранено', saving: 'Сохранение…',
      stale: 'Настройки изменились. Проверьте текущие значения.', busy: 'Дождитесь сохранения.',
      invalid: 'Проверьте значения полей.', badPeer: 'Укажите один IPv4 из диапазона 100.64.0.0–100.127.255.255 или оставьте поле пустым.',
      badProviders: 'Проверьте ID провайдеров. Маски, openai-codex и llm-remote не разрешены.',
      noEditor: 'Редактор настроек недоступен в этом профиле.', saveFailed: 'Сохранение не подтверждено. Проверьте настройки.',
      offline: 'Нет ответа от DSH. Повторяем подключение…',
    }
    const en = {
      binding:'Slot binding',adapter:'Search adapter',proof:'Search evidence',
      searchTitle:'ChatGPT search via tunnel',searchOff:'Slot search unavailable. Check that ChatGPT Multi-Account 0.5.20 or newer with chatgptSlotSearch v1 is enabled.',
      searchHint:'Enter the client IP, select verified slots, then enable search. Uses ChatGPT quota. Approve slots again after changing the IP or binding.',searchCount:'Sources',
      title: 'LLM · Gateway', enabled: 'Enable Tailscale gateway',
      consent: 'Only enable with permission from the network owner. The home client can make requests using your accounts and consume their quotas.',
      ip: 'Gateway IPv4 for the home client', peer: 'Home client Tailscale IPv4',
      hint: 'Leave blank to register without sharing models. Then check the address in LLM · Client and save it here.',
      providers: 'Additional provider IDs, comma-separated',
      available: 'Select providers from DSH or enter IDs manually',
      unavailable: 'Provider list unavailable. You can still enter IDs manually.',
      default: 'ChatGPT Multi-account is automatically available when configured. Leave blank to share only that provider. Do not enter API keys.',
      loading: 'Loading…', starting: 'Starting…', login: 'Sign-in required', signIn: 'Sign in to Tailscale',
      ready: 'Gateway ready', connected: 'Client connected', disconnected: 'Client disconnected',
      restarting:'Restarting network helper', restartAt:'Restart at',
      running: 'Active requests', capacity: 'Concurrent request limit',
      results:'Since gateway startup', ok:'Successful responses', failed:'Failed attempts', recovered:'Of these, recovered',
      aborted:'Cancellations', offloads:'Requests to offload older images',
      legacyDiagnostics:'This gateway version does not count failures, cancellations, and offloads separately.',
      recentErrors:'Recent failed attempts (up to 32, in memory only)',
      recentOffloads:'Recent offload requests (up to 32, in memory only)',
      offloadInfo:'Offloading removes older images from the request context. It does not delete files.',
      offloadImages:'Images to offload',
      recoveredAt:'The same step later succeeded', partial:'Stream data arrived before the failure', retryAfter:'Recommended wait before retrying',
      TRANSPORT:'The connection between the work PC and the model provider failed; this is not necessarily a Tailscale issue.',
      TIMEOUT:'The work PC timed out waiting for the model provider to respond.',
      CATALOG_TIMEOUT:'The work PC timed out waiting for the ChatGPT catalog while checking model availability.',
      CATALOG_NETWORK:'The work PC could not connect to the ChatGPT catalog to check model availability.',
      RATE_LIMIT:'The provider temporarily limited the request rate. Wait before trying again.',
      messages:'messages', images:'images', size:'MiB', seconds:'s', provider:'provider', media:'model check', attachments:'attachments', request:'request', delivery:'delivery',
      closed: 'Gateway stopped', disabled: 'Gateway disabled', error: 'Gateway error',
      save: 'Save', saved: 'Saved', saving: 'Saving…',
      stale: 'Settings changed. Review the current values.', busy: 'A save is in progress.',
      invalid: 'Check the settings.', badPeer: 'Enter a single IPv4 in 100.64.0.0–100.127.255.255 or leave blank.',
      badProviders: 'Check provider IDs. Wildcards, openai-codex and llm-remote are not allowed.',
      noEditor: 'The configuration editor is unavailable in this profile.', saveFailed: 'Save not confirmed. Check the settings.',
      offline: 'No response from DSH. Retrying…',
    }
    const stack = { display: 'grid', gap: 8, minWidth: 0 }
    const secondary = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }
    const errorStyle = { color: 'var(--dsw-alias-state-error-primary)' }
    const control = {
      background: 'var(--dsw-alias-bg-base)', border: '1px solid var(--dsw-alias-border-l2)',
      font: 'inherit', color: 'inherit', borderRadius: 8, padding: '8px 12px', minWidth: 0,
    }
    const path = 'api/dsh-llm-gateway'

    function DiagnosticEvents({ events, offload, t }) {
      if (!events?.length) return null
      return h('details', null,
        h('summary', { style: { cursor: 'pointer' } }, t(offload ? 'recentOffloads' : 'recentErrors')),
        offload && h('p', { style: secondary }, t('offloadInfo')),
        h('ol', { style: { ...stack, paddingInlineStart: 20, maxHeight: 320, overflow: 'auto' } }, events.map(e => {
          const label = offload ? `${t('offloadImages')}: ${e.offloadImages}` : `${e.code}${e.status ? ` · HTTP ${e.status}` : ''}`
          const metadata = [e.ref, e.stage && t(e.stage),
            Number.isSafeInteger(e.ms) && `${(e.ms / 1000).toFixed(1)} ${t('seconds')}`,
            Number.isSafeInteger(e.messageCount) && `${e.messageCount} ${t('messages')}`,
            Number.isSafeInteger(e.imageCount) && `${e.imageCount} ${t('images')}`,
            Number.isSafeInteger(e.requestBytes) && `${(e.requestBytes / 1048576).toFixed(2)} ${t('size')}`,
          ].filter(Boolean).join(' · ')
          return h('li', { key: `${e.ref}:${e.time}` },
            h('strong', null, `${new Date(e.time).toLocaleString()} · ${label}`),
            !offload && Object.hasOwn(en, e.code) && h('div', null, t(e.code)),
            h('div', { style: secondary }, metadata),
            Number.isSafeInteger(e.recoveredAt) && h('div', null,
              `${t('recoveredAt')}: ${new Date(e.recoveredAt).toLocaleString()}`),
            !offload && e.partial === true && h('div', { style: secondary }, t('partial')),
            !offload && e.retryAfterMs > 0 && h('div', { style: secondary },
              `${t('retryAfter')}: ${Math.ceil(e.retryAfterMs / 1000)} ${t('seconds')}`))
        })))
    }

    function Diagnostics({ stats, t }) {
      const detailed = ['failed', 'recovered', 'aborted', 'offloads'].every(key => Number.isSafeInteger(stats[key]))
      const counters = [`${t('ok')}: ${stats.completed}`]
      if (detailed) counters.push(`${t('failed')}: ${stats.failed} (${t('recovered')}: ${stats.recovered})`,
        `${t('aborted')}: ${stats.aborted}`, `${t('offloads')}: ${stats.offloads}`)
      const errors = stats.errors?.filter(e => e.code !== 'ABORTED' && e.code !== 'IMAGE_OFFLOAD_REQUIRED')
      return h('div', { style: stack },
        h('div', null, `${t('results')}: ${counters.join(' · ')}`),
        !detailed && h('div', { style: secondary }, t('legacyDiagnostics')),
        h(DiagnosticEvents, { events: errors, t }),
        h(DiagnosticEvents, { events: stats.offloadEvents, offload: true, t }))
    }

    function searchGrant(peer, search, searchSlots, searchEnabled) {
      // Stopping the helper does not revoke a still-valid grant for this peer.
      const available = !!(peer.trim() && search?.supported)
      const allowed = available ? searchSlots.filter(id => search.slots.some(s => s.binding === id && s.ready === true)) : []
      const active = searchEnabled && allowed.length > 0
      return { available, allowed, payload: {searchEnabled:active, searchSlots:active ? allowed : []} }
    }

    function Editor({ settings, available, search,save, busy, t, clear }) {
      const [enabled, setEnabled] = useState(settings.enabled)
      const [searchEnabled,setSearchEnabled]=useState(!!settings.searchEnabled)
      const [searchSlots,setSearchSlots]=useState(settings.searchSlots??[])
      const [peer, setPeer] = useState(settings.peer)
      const grant = searchGrant(peer, search, searchSlots, searchEnabled)
      function selectSlot(binding, checked) {
        const next = checked ? [...grant.allowed, binding] : grant.allowed.filter(k => k !== binding)
        setSearchSlots(next)
        if (!next.length || !grant.allowed.length) setSearchEnabled(false)
      }
      const [ids, setIds] = useState(settings.allowedProviders.join(', '))
      const selected = new Set(ids.split(',').map(s => s.trim()).filter(Boolean))
      function toggle(provider, checked) {
        const next = new Set(selected)
        if (checked) next.add(provider)
        else next.delete(provider)
        setIds([...next].join(', '))
      }
      function field(key, hint, value, setValue) {
        return h('label', { style: stack }, t(key),
          h('input', { style: control, value, autoComplete: 'off', spellCheck: false, disabled: busy,
            onChange: e => setValue(e.target.value) }), h('span', { style: secondary }, t(hint)))
      }
      return h('form', { style: { ...stack, gap: 20 }, autoComplete: 'off', onChange: clear,
        onSubmit(e) {
          e.preventDefault()
          if (!busy) save({ enabled, peer: peer.trim(), allowedProviders: [...selected], ...grant.payload })
        } },
      h('div', { style: stack }, h('label', null,
        h('input', { type: 'checkbox', checked: enabled, disabled: busy, onChange: e => setEnabled(e.target.checked) }), ' ', t('enabled')),
      h('span', { style: secondary }, t('consent'))),
      field('peer', 'hint', peer, value => {
        if (value.trim() !== peer.trim()) { setSearchEnabled(false); setSearchSlots([]) }
        setPeer(value)
      }),
      h('div', { style: stack },
        available == null && h('span', { style: secondary }, t('unavailable')),
        available?.length > 0 && h('div', { style: stack }, t('available'),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
            available.map(provider => h('label', { key: provider, style: { ...control, cursor: 'pointer' } },
              h('input', { type: 'checkbox', checked: selected.has(provider), disabled: busy,
                onChange: e => toggle(provider, e.target.checked) }), ' ', provider)))),
        field('providers', 'default', ids, setIds)),
      search && h('div',{style:stack},
        h('label',null,h('input',{type:'checkbox',role:'switch',checked:grant.payload.searchEnabled,'aria-checked':grant.payload.searchEnabled,disabled:busy||!grant.allowed.length,onChange:e=>setSearchEnabled(e.target.checked)}),' ',t('searchTitle')),
        h('span',{style:secondary},t(search.supported?'searchHint':'searchOff')),
        search.supported && search.slots.map(({binding,ready})=>h('label',{key:binding},
          h('input',{type:'checkbox',checked:grant.allowed.includes(binding),disabled:busy||!grant.available||!ready,onChange:e=>selectSlot(binding,e.target.checked)}),' #',binding.slice(0,8))),
        search.last && h('span',{role:'status',style:secondary},`${t(search.last.stage)} · ${search.last.code} · #${search.last.slot??'—'} · ${search.last.ms} ms · ${t('searchCount')}: ${search.last.count}`)),
      h('button', { type: 'submit', disabled: busy, style: { ...control, justifySelf: 'start', cursor: busy ? 'wait' : 'pointer' } }, t(busy ? 'saving' : 'save')))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(id, 'ru', ru))
        ctx.effect(() => ctx.locale.register(id, 'en', en))
        ctx.effect(()=>ctx.locale.register(id,'zh',{...en,title:'LLM · 网关',save:'保存',saved:'已保存',saving:'保存中…',binding:'账号绑定',adapter:'搜索适配器',proof:'搜索确认',searchTitle:'通过隧道使用 ChatGPT 搜索',searchOff:'按账号搜索不可用。请检查是否已启用支持 chatgptSlotSearch v1 的 ChatGPT Multi-Account 0.5.20 或更高版本。',searchHint:'输入客户端 IP，勾选已核实的账号后启用搜索。搜索将消耗 ChatGPT 配额，更换 IP 或绑定后需再次确认。',searchCount:'来源'}))
        const t = ctx.locale.bind(id)
        function Page() {
          useSyncExternalStore(fn => ctx.locale.subscribe(fn), () => ctx.locale.getSnapshot())
          const [data, setData] = useState(null)
          const [offline, setOffline] = useState(false)
          const [busy, setBusy] = useState(false)
          const [notice, setNotice] = useState('')
          useEffect(() => {
            if (busy) return
            const controller = new AbortController()
            const { signal } = controller
            let timer
            async function poll() {
              try {
                const res = await fetch(path, { cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) })
                if (!res.ok) throw new Error()
                const current = await res.json()
                if (!signal.aborted) { setData(current); setOffline(false) }
              } catch {
                if (!signal.aborted) setOffline(true)
              }
              if (!signal.aborted) timer = setTimeout(poll, 3000)
            }
            poll()
            return () => { controller.abort(); clearTimeout(timer) }
          }, [busy])
          async function save(next) {
            setBusy(true)
            setNotice('')
            try {
              const res = await fetch(path, { method: 'POST', signal: AbortSignal.timeout(30000),
                headers: { 'content-type': 'application/json', 'x-dsh-gateway': data.nonce }, body: JSON.stringify(next) })
              const result = await res.json()
              if (res.ok && result.ok) { setData(null); setNotice('saved') }
              else setNotice(Object.hasOwn(en, result.error) ? result.error : 'saveFailed')
            } catch { setNotice('saveFailed') }
            finally { setBusy(false) }
          }
          const status = data?.status, stats=status?.diagnostics
          const state = offline ? 'offline' : !data ? 'loading' : data.settings.enabled ? status.state : 'disabled'
          return h('section', { style: { ...stack, gap: 20, fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere' } },
            h('div', { role: 'status', style: { ...stack, background: 'var(--dsw-alias-bg-layer-1)', padding: 16,
              border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 12 } },
            h('strong', { style: offline || state === 'error' ? errorStyle : undefined }, t(state),
              state==='restarting' && Number.isSafeInteger(status.restarts) && status.restarts>=0 && ` #${status.restarts+1}`),
            state==='restarting' && Number.isSafeInteger(status.restartAt) && status.restartAt>Date.now() && status.restartAt<=8.64e15 &&
              h('span',{style:secondary},`${t('restartAt')} ${new Date(status.restartAt).toLocaleTimeString()}`),
            state === 'connected' && Number.isSafeInteger(status.active) && Number.isSafeInteger(status.limit) && status.limit > 0 &&
              h('div', { style: { ...secondary, fontVariantNumeric: 'tabular-nums' } }, t('running'), ': ',
                h('strong', { style: { color: 'var(--dsw-alias-label-primary)' } }, status.active), ' · ', t('capacity'), ': ', status.limit),
            (state === 'starting' || state === 'loading' || state==='restarting') && h('progress', { 'aria-label': t(state) }),
            !offline && status?.ip && h('div', null, t('ip'), ': ', h('code', { style: { userSelect: 'all' } }, status.ip)),
            state === 'login' && status.url && h('a', { href: status.url, target: '_blank', rel: 'noopener noreferrer',
              style: { color: 'var(--dsw-alias-brand-primary)' } }, t('signIn')),
            !offline && state!=='restarting' && status?.message && h('span', { style: secondary }, status.message)),
            !offline && stats && h(Diagnostics, { stats, t }),
            data && h(Editor, { key: data.nonce, t, settings: data.settings, available:data.availableProviders,search:data.search,busy, save, clear: () => setNotice('') }),
            busy && h('progress', { 'aria-label': t('saving') }),
            notice && h('div', { role: 'status', style: notice === 'saved' ? secondary : errorStyle }, t(notice)))
        }
        ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id, order: 50, label: () => t('title') }, Page))
      },
    }
  },
})
