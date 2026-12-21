import { createProviders } from './providers.js'
import { createBridge } from './bridge.js'
import { installSettings } from './settings.js'

export const inject = ['llm', 'connection']

export function apply(ctx, config) {
  installSettings(ctx, config, ({ peer, allowedProviders }) => {
    const providers = createProviders(ctx, allowedProviders)
    return createBridge(ctx, { mode: 'gateway', peer, providers })
  })
}
