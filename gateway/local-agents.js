import { installRouting } from './routing.js'

// Only applies to the native ChatGPT provider on the gateway machine. Do
// not query the network on every prompt, read credentials or change slots.
export function localAgents(ctx,providers) {
  const hints=new WeakMap()
  installRouting(ctx,{
    provider:'chatgpt-session',name:'llm-gateway-subagent-routing',
    coldHint:'For a new independent subagent, a native selection or configured child default takes precedence. Without those, omit route fields and use a description prefix for a standard-window profile, e.g. [gpt-6.2-sol:medium] or [gpt-6.3-astra:high]. No prefix inherits the actual parent route and depth. The host checks availability on this account at launch. Use max, ultra or persistent only when requested.',
    cached(parent,key) {
      const hint=hints.get(parent)
      if (hint?.key===key && hint.until>Date.now()) return hint.row
    },
    async prepare(parent,key,signal) {
      const id=await providers.sessionSlot(parent.id)
      if (!id) throw Error('Сначала выберите аккаунт ChatGPT в основном чате.')
      const row=await providers.localProfiles(id,signal)
      signal?.throwIfAborted()
      return {row,async confirm(child,signal) {
        const [current,assigned]=await Promise.all([providers.sessionSlot(parent.id),providers.sessionSlot(child.id)])
        signal?.throwIfAborted()
        if (current!==id || (assigned!==null && assigned!==id)) return
        hints.set(parent,{key,row,until:Date.now()+60000})
        return row
      }}
    },
  })
}
