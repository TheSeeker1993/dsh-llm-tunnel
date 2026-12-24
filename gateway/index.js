import { createProviders } from './providers.js'
import { createBridge } from './bridge.js'
import { supervise } from './supervisor.mjs'
import { installSettings } from './settings.js'
import { sweep, withImages } from './transient-images.js'

export const inject = ['llm', 'connection', 'attachments', 'loader']

export function apply(ctx, config) {
  installSettings(ctx, config, ({ peer, allowedProviders }) => {
    void sweep()
    const providers = createProviders(ctx, allowedProviders)
    providers.withImages = (signal,dispatch) => withImages(ctx,signal,dispatch)
    return supervise(()=>createBridge(ctx, { mode: 'gateway', peer, providers }))
  })
}
