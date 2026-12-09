import { definePlugin } from '@greypan/js-kit'

import type { HostPluginContext, SandboxHostPlugin } from '../base'

/** 自动将当前 `snapshot.height` 同步到已挂载的 `iframe.style.height`。 */
export function withAutoHeight(): SandboxHostPlugin {
  return definePlugin<Record<never, never>, HostPluginContext>(ctx => {
    let lastAppliedHeight: number | undefined

    const syncHeight = (frame: HTMLIFrameElement | null): void => {
      if (!frame) return
      const next = ctx.getSnapshot().height
      if (next === lastAppliedHeight && frame.style.height === `${next}px`) return
      lastAppliedHeight = next
      frame.style.height = `${next}px`
    }

    const unsubscribe = ctx.subscribe(() => {
      syncHeight(ctx.getFrame())
    })

    ctx.onAttach(frame => {
      lastAppliedHeight = undefined
      syncHeight(frame)
    })

    ctx.onDispose(unsubscribe)

    return {}
  })
}
