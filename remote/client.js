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
        where: 'В чате под полем сообщения → «Удалённая модель».', unavailable: 'Сохранено, недоступно',
        warning: 'Только удалённые модели. Во всех чатах профиля DSH блокируется генерация через другие провайдеры, даже до входа и при обрыве связи. HTTP-запросы сторонних плагинов не блокируются.',
        notice: 'История чата и инструменты передаются шлюзу. Вложения не поддерживаются. Прямые провайдеры могут оставаться в меню, но генерация через них отключена при включённом туннеле.',
        save: 'Сохранить', saved: 'Сохранено', ip: 'Ваш IP', loginLink: 'Войти в Tailscale', status: 'Состояние',
        starting: 'Запуск', login: 'Требуется вход', ready: 'Узел готов', connected: 'Шлюз подключён', disabled: 'Выключено',
        disconnected: 'Нет связи со шлюзом', error: 'Ошибка', closed: 'Остановлено', refresh: 'Обновить',
        reload: 'Не удалось прочитать настройки. Обновите страницу.', invalid: 'Нужен IPv4 Tailscale (100.64.0.0–100.127.255.255) или пустое поле.',
        saveFailed: 'Не удалось сохранить настройки. Проверьте доступ к профилю.', pick: 'Удалённая модель',
        hint: 'Откройте аккаунт и нажмите на модель, чтобы выбрать её для этого чата. Уровень рассуждения можно изменить в обычном меню моделей.',
        empty: 'Шлюз не предоставил моделей.', catalogError: 'Не удалось получить каталог. Проверьте соединение и разрешения шлюза.',
        failed: 'Модель не выбрана. Обновите каталог и проверьте состояние чата.', active: 'Выбрано', noQuota: 'Нет данных о лимитах',
        remaining: 'Осталось', reset: 'Сброс', setup: 'Настройки → LLM · Клиент',
      },
      en: {
        title: 'LLM · Client', enabled: 'Enable Tailscale tunnel', peer: 'Gateway Tailscale IPv4',
        help: 'For first sign-in enable the tunnel, leave the address blank and click Save. Sign in to Tailscale, give your IP to the gateway administrator, then enter the gateway IP here and save again.',
        where: 'Below the composer → Remote model.', unavailable: 'Saved, unavailable',
        warning: 'Remote models only. This blocks generation via other providers in all DSH profile sessions, even before sign-in or while offline. Third-party plugins can still make HTTP requests.',
        notice: 'History and tools are sent to the gateway. Attachments are not supported. Direct providers may still appear in menus but generation is blocked while the tunnel is enabled.',
        save: 'Save', saved: 'Saved', ip: 'Your IP', loginLink: 'Sign in to Tailscale', status: 'Status',
        starting: 'Starting', login: 'Sign-in required', ready: 'Node ready', connected: 'Gateway connected', disabled: 'Disabled',
        disconnected: 'Gateway disconnected', error: 'Error', closed: 'Stopped', refresh: 'Refresh',
        reload: 'Cannot read settings. Reload the page.', invalid: 'Enter a Tailscale IPv4 (100.64.0.0–100.127.255.255) or leave blank.',
        saveFailed: 'Could not save settings. Check profile access.', pick: 'Remote model',
        hint: 'Expand an account and choose a model for this chat. Adjust reasoning in the regular model menu.',
        empty: 'No models shared by the gateway.', catalogError: 'Could not load models. Check the connection and gateway permissions.',
        failed: 'Selection failed. Refresh the catalog and check chat status.', active: 'Selected', noQuota: 'Limits unavailable',
        remaining: 'Remaining', reset: 'Resets', setup: 'Settings → LLM · Client',
      },
      zh: {
        title: 'LLM · 客户端', enabled: '启用 Tailscale 隧道', peer: '网关 Tailscale IPv4',
        help: '首次登录请启用隧道，地址留空并保存。登录 Tailscale，将本机 IP 告知网关管理员，再输入网关 IP 并保存。',
        where: '输入框下方 → 远程模型。', unavailable: '已保存，暂不可用',
        warning: '仅远程模型。启用后当前配置的所有会话均禁止其他提供商生成，即使尚未登录或已离线。第三方插件仍可发出 HTTP 请求。',
        notice: '聊天历史和工具将发送至网关。不支持附件。启用后直连提供商可能仍在菜单中，但无法生成。',
        save: '保存', saved: '已保存', ip: '本机 IP', loginLink: '登录 Tailscale', status: '状态',
        starting: '启动中', login: '请登录', ready: '节点就绪', connected: '网关已连接', disabled: '未启用',
        disconnected: '网关已断开', error: '错误', closed: '已停止', refresh: '刷新',
        reload: '读取设置失败，请刷新页面。', invalid: '请输入 Tailscale IPv4（100.64.0.0–100.127.255.255）或留空。',
        saveFailed: '保存失败，请检查配置权限。', pick: '远程模型', hint: '展开账号并选择当前聊天模型。在常规模型菜单中调整推理强度。',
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

    // Keep status and model reads distinct: a closed picker never polls quotas.
    function useSnapshot(open, settings, watch = false) {
      const [data, setData] = useState(null), [revision, refresh] = React.useReducer(n => n + 1, 0)
      const [loading, setLoading] = useState(true)
      useEffect(() => {
        const controller = new AbortController()
        let timer
        async function poll(first) {
          if (first) setLoading(true)
          try {
            const result = await request(open ? '?accounts' + (first ? '&refresh' : '') : '', controller.signal)
            if (!controller.signal.aborted) setData(result)
          } catch {
            if (!controller.signal.aborted) setData(null)
          } finally {
            if (!controller.signal.aborted) {
              setLoading(false)
              if (settings || open || watch) timer = setTimeout(poll, settings ? 3000 : open ? 20000 : 10000)
            }
          }
        }
        void poll(true)
        return () => { controller.abort(); clearTimeout(timer) }
      }, [open, settings, watch, revision])
      return { data, loading, refresh }
    }

    function Settings({ t }) {
      const { data, loading, refresh } = useSnapshot(false, true)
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
      return h('section', { style: { ...stack, maxWidth: 660, gap: 16 } },
        h('h2', { style: { fontSize: 18, margin: 0 } }, t('title')),
        (saving || loading) && progress(), !data && !loading && alert(t('reload')),
        data && h('div', { style: stack },
          h('div', { role: 'status' }, t('status'), ': ', h('b', null, t(data.state)), data.message && ` · ${data.message}`),
          data.ip && h('div', null, t('ip'), ': ', h('code', { style: { userSelect: 'all' } }, data.ip)),
          data.url && h('a', { href: data.url, target: '_blank', rel: 'noopener noreferrer', style: { color: accent } }, t('loginLink'))),
        current && h('div', { style: stack },
          h('strong', { style: { borderLeft: '3px solid var(--dsw-alias-state-warn-primary)', paddingLeft: 10 } }, t('warning')),
          h('label', { style: row }, h('input', { type: 'checkbox', disabled: saving, checked: current.enabled, onChange: e => change({ enabled: e.target.checked }) }), t('enabled')),
          h('label', { style: stack }, t('peer'), h('input', { style: field, autoComplete: 'off', disabled: saving, value: current.peer, placeholder: '100.64.0.1', onChange: e => change({ peer: e.target.value }) })),
          h('div', { style: muted }, t('help')),
          h('div', { style: row }, button(t('save'), save, saving || !draft || !data, true), feedback === 'saved' && h('span', { role: 'status' }, t('saved'))),
          feedback && feedback !== 'saved' && alert(t(feedback))),
        h('div', { style: { borderTop: border, paddingTop: 12 } }, h('strong', null, t('where')), ' ', t('hint'), ' ', t('notice')))
    }

    function Account({ account, t, current, select, busy }) {
      const selected = account.models.some(m => m.id === current)
      return h('details', { open: selected || undefined, style: { borderTop: border, padding: '8px 0' } },
        h('summary', { style: { cursor: 'pointer' } }, h('strong', null, account.label), ' · ', account.provider,
          account.plan && ` · ${account.plan}`, selected && ` · ${t('active')}`,
          account.limits.length === 0 && h('span', { style: muted }, ' · ', t('noQuota')),
          account.limits.map((limit, index) => h('span', { key: index, style: row }, limit.label,
            h('progress', { max: 100, value: limit.remaining, 'aria-label': limit.label, style: { accentColor: accent, width: 90 } }),
            `${t('remaining')}: ${limit.remaining}%`, limit.resetAt > 0 && h('span', { style: muted }, `${t('reset')}: ${new Date(limit.resetAt).toLocaleString()}`)))),
          h('div', { style: { ...row, paddingTop: 8 } }, account.models.length ? account.models.map(model => button(
            model.name + (model.context ? ` · ${model.context.contextWindow.toLocaleString()}` : ''),
            () => select(model), busy || current === model.id, current === model.id, model.id)) : t('empty')))
    }

    function Picker({ t, directory, useSession }) {
      const [open, toggle] = useState(false), [saving, setSaving] = useState(false), [failed, setFailed] = useState(false)
      const busy = useSession(s => s.running || s.awaitingFirstTurn || s.pendingSubmissions.length > 0 || s.removed || s.subagent !== null)
      const { current, groups } = useSyncExternalStore(directory.store.subscribe, directory.store.getSnapshot, directory.store.getSnapshot)
      const active = current?.provider === 'llm-remote' ? current.model : undefined
      const { data, loading, refresh } = useSnapshot(open, false, !!active && !open)
      const selected = data?.accounts?.find(a => a.models.some(m => m.id === active))
      const [last, remember] = useState(null)
      const known = groups?.find(g => g.id === 'llm-remote')?.models.find(m => m.id === active)
      const label = selected ? `${selected.label} · ${selected.models.find(m => m.id === active).name}` : undefined
      useEffect(() => {
        if (!active) return
        if (label) remember({ id: active, label, peer: data.peer, found: true })
        else if (data?.accounts || data?.catalogError) remember(old => ({ id: active,
          label: old?.id === active ? old.label : known?.name, peer: data.peer, found: false }))
        else if (known && data?.state === 'connected') remember(old => old?.id === active ? old : { id: active, label: known.name, peer: data.peer, found: true })
      }, [active, label, data, known?.name])
      const previous = active && last?.id === active ? last : null
      const available = active && data?.state === 'connected' && !data.catalogError &&
        (data.accounts ? !!selected : previous ? previous.found && previous.peer === data.peer : !!known)
      const caption = active && [label ?? previous?.label ?? known?.name, !available && t(data?.state === 'disabled' ? 'disabled' : 'unavailable')].filter(Boolean).join(' · ')
      async function select(model) {
        if (saving || busy) return
        setSaving(true); setFailed(false)
        try {
          await directory.load()
          const effort = model.reasoning?.defaultEffort
          const result = await directory.select({ provider: 'llm-remote', model: model.id, ...(effort && { reasoningEffort: effort }) })
          setFailed(!result.ok)
        } catch { setFailed(true) } finally { setSaving(false) }
      }
      return h('details', { open, onToggle: e => toggle(e.currentTarget.open), style: { minWidth: 0, maxWidth: '100%', fontSize: 12 } },
        h('summary', { style: { cursor: 'pointer', color: available ? accent : muted.color } }, t('pick'), caption && ` · ${caption}`),
        open && h('div', { style: { ...stack, padding: 12, maxHeight: '35vh', overflow: 'auto', border, borderRadius: 10 } },
          h('div', { style: row }, data && t(data.state), button(t('refresh'), () => { setFailed(false); refresh() }, loading || saving)),
          (loading || saving) && progress(), failed && alert(t('failed')), !data && !loading && alert(t('reload')),
          data?.catalogError && alert(t('catalogError')), data && data.state !== 'connected' && t('setup'),
          data?.accounts && h('div', null, h('div', { style: muted }, t('hint'), ' ', t('notice')),
            !data.accounts.length && t('empty'), data.accounts.map(account => h(Account, { key: account.id, t, account, select, current: active, busy: busy || saving || loading })))))
    }
    return {
      inject: ['slots', 'locale', 'modelDirectories'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, copy), 'LLM remote: locale')
        const t = ctx.locale.bind(ns)
        ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: ns, locale: ns, order: 43, label: () => t('title') }, () => h(Settings, { t })))
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({ name: 'conversation.composer.dock', id: ns, order: 5, locale: ns },
          props => h(Picker, { key: props.sessionId, t, directory: ctx.modelDirectories.directoryFor(props.sessionId), useSession: props.useSession })))
      },
    }
  },
})
