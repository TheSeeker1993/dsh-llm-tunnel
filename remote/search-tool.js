export const testQuery = 'Latest stable Node.js release site:nodejs.org'

// Invoke the current agent's ordinary root tool, not a provider or a tool
// definition. DSH applies visibility, approval, guards and execution hooks.
// No `log`: this is an owner-initiated probe outside a model turn. Only the
// tunnel's correlated provider proof can establish a successful slot search.
export async function runSearchTool(ctx, agent, signal, callId) {
  try {
    signal.throwIfAborted()
    if (agent && typeof callId === 'string' && callId.length > 0) {
      const tools=ctx.get('tools')
      const { results } = await tools.execute({ agent, signal, calls: [{
        type: 'tool-call', id: callId, name: 'web_search',
        arguments: JSON.stringify({ queries: [testQuery] }),
      }] })
      if (!signal.aborted && Array.isArray(results) && results.length === 1 &&
          results[0]?.callId === callId && results[0].result?.isError === false) return
    }
  } catch { /* Never export tool output, policy messages, provider errors or causes. */ }
  const code = signal?.aborted ? 'ABORTED' : 'TOOL_UNAVAILABLE'
  throw Object.assign(new Error(`GPT_SEARCH_${code}`), { code })
}
