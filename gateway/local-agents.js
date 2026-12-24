import { installRouting } from './routing.js'

// Only applies to the native ChatGPT provider on the gateway machine. Do
// not query the network on every prompt, read credentials or change slots.
export function localAgents(ctx,providers) {
  const hints=new WeakMap()
  installRouting(ctx,{
    provider:'chatgpt-session',name:'llm-gateway-subagent-routing',
    coldHint:'For independent subagent calls on this local ChatGPT account, choose the requested model and reasoning depth in the subagent description prefix, e.g. [gpt-6.2-sol:medium] or [gpt-6.3-astra:high]. Omit provider, model and reasoning_effort. These profiles are separate from global list_subagent_models. The host checks availability on this account at launch. Only standard windows are used (GPT-6.2 Sol 500K, GPT-6.3 Astra 272K), not the parent override. Use max, ultra or persistent only when requested.',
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
