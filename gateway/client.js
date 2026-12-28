window.__ModuleLoader__.load({
  id: 'dsh-llm-gateway',
  factory(require) {
    const { createElement: h, useState, useEffect, useSyncExternalStore } = require('react')
    const id = 'dsh-llm-gateway'
    const ru = {
      binding:'Привязка слота',adapter:'Поисковый адаптер',proof:'Подтверждение поиска',
      searchTitle:'Поиск ChatGPT через туннель',searchOff:'Поиск по слоту недоступен. Проверьте, включён ли ChatGPT Multi-Account 0.5.20 или новее с chatgptSlotSearch v1.',
      searchHint:'Отметьте слоты и включите поиск. Он расходует квоту ChatGPT. Разрешение действует для всех клиентов. При добавлении адреса подтвердите список слотов, при смене подписки выберите слот заново.',searchCount:'Источников',
      title: 'LLM · Шлюз', enabled: 'Включить шлюз Tailscale',
      consent: 'Только с разрешения владельца сети. У всех клиентов одинаковый доступ к моделям, квотам и ручным сбросам аккаунтов. Добавляйте только доверенные устройства.',
      ip: 'IPv4 шлюза для всех клиентов', peer: 'Разрешённые клиенты · IPv4 Tailscale',
      hint: 'До 8 адресов, каждый с новой строки. Сверьте их с «LLM · Клиент» на каждом ПК. Удалите строку для отзыва доступа или оставьте поле пустым для регистрации без доступа. Сохранение перезапускает шлюз.',
      clients:'Подключено клиентов', stop:'Остановить без сохранения правок',
      confirmPeers:'Подтвердите доступ новых устройств к моделям, общим квотам и ручным сбросам аккаунтов:',
      confirmSearch:'Разрешить поиск ChatGPT всем клиентам через следующие слоты:',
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
      invalid: 'Проверьте значения полей.', badPeer: 'Допускается до 8 разных IPv4 из диапазона 100.64.0.0–100.127.255.255, кроме адреса шлюза. Укажите по одному на строку.',
      badProviders: 'Проверьте ID провайдеров. Маски, openai-codex и llm-remote не разрешены.',
      noEditor: 'Редактор настроек недоступен в этом профиле.', saveFailed: 'Сохранение не подтверждено. Проверьте настройки.',
      offline: 'Нет ответа от DSH. Повторяем подключение…',
    }
    const en = {
      binding:'Slot binding',adapter:'Search adapter',proof:'Search evidence',
      searchTitle:'ChatGPT search via tunnel',searchOff:'Slot search unavailable. Check that ChatGPT Multi-Account 0.5.20 or newer with chatgptSlotSearch v1 is enabled.',
      searchHint:'Select verified slots, then enable search. Uses ChatGPT quota. All clients share these grants. Confirm them when adding a client and select a slot again after a subscription change.',searchCount:'Sources',
      title: 'LLM · Gateway', enabled: 'Enable Tailscale gateway',
      consent: 'Only enable with permission from the network owner. All clients share access to the same models, quotas and manual resets. Add trusted devices only.',
      ip: 'Gateway IPv4 for all clients', peer: 'Allowed clients · Tailscale IPv4',
      hint: 'Up to 8 addresses, one per line. Check LLM · Client on each device. Delete a line to revoke access or leave blank for registration only. Saving restarts the gateway.',
      clients:'Clients connected', stop:'Stop without saving edits',
      confirmPeers:'Grant these devices access to models, shared quotas and manual resets?',
      confirmSearch:'Allow all clients to use ChatGPT search through these slots?',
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
      invalid: 'Check the settings.', badPeer: 'Use up to 8 distinct IPv4 addresses in 100.64.0.0–100.127.255.255, excluding the gateway. One per line.',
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

    const addresses = settings => settings.peers ?? (settings.peer ? [settings.peer] : [])
    function parseAddresses(text, localIp) {
      const peers=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
      if (peers.length>8 || new Set(peers).size!==peers.length || peers.includes(localIp)) return null
      for (const address of peers) {
        const parts=address.split('.')
        if (parts.length!==4 || parts[0]!=='100' || parts[1]<64 || parts[1]>127 ||
            parts.some(n=>!/^(0|[1-9]\d{0,2})$/.test(n) || Number(n)>255)) return null
      }
      return peers
    }
    function confirmedSettings(settings, peers, fields, t) {
      const current=addresses(settings), added=peers.filter(ip=>!current.includes(ip))
      const result={...fields,...(peers.length>1 ? {peer:'',peers} : {peer:peers[0]??''})}
      if (!added.length) return result
      if (!window.confirm(`${t('confirmPeers')}\n\n${added.join('\n')}`)) return null
      result.confirmPeers=added
      if (fields.searchEnabled) {
        const slots=fields.searchSlots.map(id=>'#'+id.slice(0,8)).join(', ')
        if (!window.confirm(`${t('confirmSearch')}\n\n${slots}`)) return null
        result.confirmSearch=fields.searchSlots
      }
      return result
    }

    function Editor({ settings, available, search,save, busy, t, clear, localIp }) {
      const [enabled, setEnabled] = useState(settings.enabled)
      const [searchEnabled,setSearchEnabled]=useState(!!settings.searchEnabled)
      const [searchSlots,setSearchSlots]=useState(settings.searchSlots??[])
      const [peer, setPeer] = useState(addresses(settings).join('\n'))
      const peers=parseAddresses(peer,localIp)
      const grant = searchGrant(peers ? peer : '', search, searchSlots, searchEnabled)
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
          if (busy || !peers) return
          const next=confirmedSettings(settings,peers,{enabled,allowedProviders:[...selected],...grant.payload},t)
          if (next) save(next)
        } },
      h('div', { style: stack }, h('label', null,
        h('input', { type: 'checkbox', checked: enabled, disabled: busy, onChange: e => setEnabled(e.target.checked) }), ' ', t('enabled')),
      h('span', { style: secondary }, t('consent'))),
      h('label', {style:stack},t('peer'),
        h('textarea',{style:{...control,resize:'vertical',fontVariantNumeric:'tabular-nums'},value:peer,rows:Math.min(8,Math.max(3,peer.split('\n').length+1)),
          autoComplete:'off',spellCheck:false,disabled:busy,'aria-invalid':!peers,onChange:e=>setPeer(e.target.value)}),
        peers ? h('span',{style:secondary},t('hint')) : h('span',{role:'alert',style:errorStyle},t('badPeer'))),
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
      h('div',{style:{display:'flex',gap:8,flexWrap:'wrap'}},
        h('button', { type: 'submit', disabled: busy || !peers, style: { ...control, cursor: busy ? 'wait' : 'pointer' } }, t(busy ? 'saving' : 'save')),
        settings.enabled && h('button',{type:'button',disabled:busy,style:control,onClick:()=>save({...settings,enabled:false})},t('stop'))))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(id, 'ru', ru))
        ctx.effect(() => ctx.locale.register(id, 'en', en))
        ctx.effect(()=>ctx.locale.register(id,'zh',{...en,title:'LLM · 网关',save:'保存',saved:'已保存',saving:'保存中…',binding:'账号绑定',adapter:'搜索适配器',proof:'搜索确认',searchTitle:'通过隧道使用 ChatGPT 搜索',searchOff:'按账号搜索不可用。请检查是否已启用支持 chatgptSlotSearch v1 的 ChatGPT Multi-Account 0.5.20 或更高版本。',searchHint:'所有客户端共享搜索权限和额度。新增客户端后请确认授权，更换订阅后请重新选择账号。',searchCount:'来源',
          peer:'允许的客户端 · Tailscale IPv4',ip:'所有客户端使用的网关 IPv4',clients:'已连接客户端',stop:'停止网关并放弃修改',
          consent:'仅添加可信设备。所有客户端共享模型、配额和手动重置权限。',hint:'每行一个地址，最多 8 个。删除一行撤销权限，留空仅注册。保存时会重启网关。',
          badPeer:'请填写最多 8 个不同的 IPv4 地址（100.64.0.0–100.127.255.255），每行一个，不要填入网关本身的地址。',
          confirmPeers:'允许以下新设备使用模型、共享配额和手动重置功能？',confirmSearch:'允许所有客户端使用下列账号进行 ChatGPT 搜索？'}))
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
          const peers=data ? addresses(data.settings) : []
          const clients=state==='connected' ? status.clients??[] : []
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
            !offline && peers.length>0 && h('div',{style:{...stack,...secondary,gap:3}},
              `${t('clients')}: ${clients.length} / ${peers.length}`,
              peers.map(peer=>{
                const current=clients.find(c=>c.peer===peer)
                return h('div',{key:peer},h('code',{style:{userSelect:'all'}},peer),' · ',current ? `${t('connected')} · ${t('running')}: ${current.active}` : t('disconnected'))
              })),
            state === 'login' && status.url && h('a', { href: status.url, target: '_blank', rel: 'noopener noreferrer',
              style: { color: 'var(--dsw-alias-brand-primary)' } }, t('signIn')),
            !offline && state!=='restarting' && status?.message && h('span', { style: secondary }, status.message)),
            !offline && stats && h(Diagnostics, { stats, t }),
            data && h(Editor, { key: data.nonce, t, settings: data.settings, available:data.availableProviders,search:data.search,busy, save, localIp:status.ip,clear: () => setNotice('') }),
            busy && h('progress', { 'aria-label': t('saving') }),
            notice && h('div', { role: 'status', style: notice === 'saved' ? secondary : errorStyle }, t(notice)))
        }
        ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id, order: 50, label: () => t('title') }, Page))
      },
    }
  },
})
