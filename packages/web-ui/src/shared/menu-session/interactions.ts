import { isEventInsideHost } from '@/shared/overlay/trigger-controller'

import { findFocusedMenuItem } from './menu-tree'

export interface MenuOutsideClickGuard {
  /** 打开动作后调用：吞掉同一帧内随后冒泡到 document 的本次 click。 */
  arm(): void
  isArmed(): boolean
  /** 事件是否发生在宿主 shadow root 或任何已打开 panel 内部。 */
  isInside(event: Event): boolean
  dispose(): void
}

export function createMenuOutsideClickGuard(
  host: HTMLElement,
  isInsideOverlayPanel: (node: Node) => boolean
): MenuOutsideClickGuard {
  let armed = false
  let disarmTimer: ReturnType<typeof setTimeout> | undefined

  const isInside = (event: Event): boolean => {
    if (isEventInsideHost(host, event)) return true
    for (const node of event.composedPath()) {
      if (node instanceof Node && isInsideOverlayPanel(node)) return true
    }
    return false
  }

  return {
    arm() {
      armed = true
      clearTimeout(disarmTimer)
      disarmTimer = setTimeout(() => {
        armed = false
      })
    },
    isArmed: () => armed,
    isInside,
    dispose() {
      clearTimeout(disarmTimer)
      armed = false
    }
  }
}

export function getFocusedMenuItemFromPanels(
  event: KeyboardEvent | undefined,
  panels: Iterable<HTMLElement | undefined>,
  itemSelector: string
): HTMLElement | undefined {
  const eventItem = event
    ?.composedPath()
    .find((node): node is HTMLElement => node instanceof HTMLElement && node.matches(itemSelector))
  if (eventItem) return eventItem

  return findFocusedMenuItem(panels)
}
