import { provider } from './adapter.js'

// Match Multi-Account's native catalog, never display labels or substrings
// (e.g. a future Sol Pro is not automatically an ordinary Sol route).
const sol = ['gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol']
const astra = ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra']
const levels = ['low', 'medium', 'high', 'xhigh']
const context = /--ctx-(272|500|872)k$/
const baseId = model => model.originalId.replace(context, '')
const ordinary = [...sol, ...astra, 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5']
export const safeSelection = (model, effort) => !!model && ordinary.includes(baseId(model)) &&
  levels.includes(effort) && model.reasoning?.efforts?.some(e=>e.id===effort && !e.hidden)

// Undefined means stop, not “use the global default”. An absent effort list
// may be a failed metadata lookup. Never delegate with an implicit effort.
export function chooseProfile(row, parentKey, profile = 'high', allowed) {
  if (row?.provider !== 'chatgpt-session' || !Array.isArray(row.models)) return
  if (allowed !== undefined && !Array.isArray(allowed)) return
  const diagnostic = profile === 'diagnostic'
  const ceiling = levels.indexOf(diagnostic ? 'high' : profile)
  if (ceiling < 0) return
  const parent = row.models.find(model => model.id === parentKey)
  if (!parent) return

  const candidates = row.models.filter(model => model === parent || allowed === undefined ||
    allowed.some(route => route?.provider === provider && route.model === model.id))
  function pick(model) {
    const efforts = model.reasoning?.efforts
    if (!Array.isArray(efforts)) return
    for (let i = ceiling; i >= 0; i--) {
      const reasoningEffort = levels[i]
      if (efforts.some(e => e.id === reasoningEffort && !e.hidden)) {
        return { provider, model: model.id, reasoningEffort }
      }
    }
  }

  // Keep the selected context for the same model. Otherwise prefer the
  // standard ID, then smaller explicit windows, regardless of catalog order.
  const contexts = model => model === parent ? -1 : Number(context.exec(model.originalId)?.[1] ?? 0)
  for (const id of diagnostic ? [...astra, ...sol] : sol) {
    const variants = candidates.filter(model => baseId(model) === id)
    variants.sort((a, b) => contexts(a) - contexts(b))
    for (const model of variants) {
      const route = pick(model)
      if (route) return route
    }
  }
  // A non-preferred parent can only be inherited, never substituted with
  // another arbitrary model or an unrecognized premium variant.
  if (ordinary.includes(baseId(parent))) {
    return pick(parent)
  }
}
