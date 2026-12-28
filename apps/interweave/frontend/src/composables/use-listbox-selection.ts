import type { WebUiButton } from '@greypan/web-ui'
import { onMounted, onScopeDispose, ref } from 'vue'

export interface UseListboxSelectionOptions {
  /** 模态弹窗打开期间保持选中项，避免弹窗内点击清空列表选中态。 */
  isModalOpen?: () => boolean
}

/**
 * 列表选中态与焦点同生共灭：焦点或点击离开列表即清空 selectedId，
 * 底部「-」按钮随之进入 disabled（Tab 不会误聚焦到「-」）。
 * 唯独指针直接按在「-」按钮上时保留选中态到本次 click 完成，否则指针按下触发列表失焦会提前禁用「-」。
 */
export function useListboxSelection(options: UseListboxSelectionOptions = {}) {
  const listboxRef = ref<HTMLElement | null>(null)
  const removeButtonRef = ref<WebUiButton | null>(null)
  const selectedId = ref<string | null>(null)
  let pointerTargetingRemove = false

  function isTargetInside(target: EventTarget | null, container: HTMLElement | null): boolean {
    if (!container || !(target instanceof Node)) return false
    let current: Node | null = target
    while (current) {
      if (current === container) return true
      const root = current.getRootNode()
      if (root instanceof ShadowRoot) current = root.host
      else current = current.parentNode
    }
    return false
  }

  function getRemoveButtonHost(): WebUiButton | null {
    const el = removeButtonRef.value as unknown
    if (el instanceof HTMLElement) return el as WebUiButton
    return (el as { $el?: WebUiButton } | null)?.$el ?? null
  }

  function disableRemoveButtonForTab() {
    const host = getRemoveButtonHost()
    if (!host) return
    host.disabled = true
    host.setAttribute('disabled', '')
    const nativeButton = host.shadowRoot?.querySelector('button')
    if (nativeButton) nativeButton.disabled = true
  }

  function handleListboxFocusOut(event: FocusEvent) {
    if (pointerTargetingRemove) return
    if (options.isModalOpen?.()) return
    if (event.relatedTarget && isTargetInside(event.relatedTarget, listboxRef.value)) return
    const removeHost = getRemoveButtonHost()
    if (removeHost && event.relatedTarget && isTargetInside(event.relatedTarget, removeHost)) return
    selectedId.value = null
  }

  function handleListboxKeydown(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !listboxRef.value || selectedId.value === null) return
    const tabStops = [
      ...listboxRef.value.querySelectorAll<HTMLElement>('[role="option"], web-ui-button, web-ui-switch')
    ].filter(
      el =>
        !el.hasAttribute('disabled') &&
        !(el as { disabled?: boolean }).disabled &&
        !el.hasAttribute('data-disabled') &&
        el.getAttribute('aria-disabled') !== 'true'
    )
    if (tabStops.length === 0) return

    const active = document.activeElement
    let currentIdx = tabStops.indexOf(active as HTMLElement)
    if (currentIdx === -1 && active instanceof Node) {
      currentIdx = tabStops.findIndex(el => el.contains(active))
    }
    if (currentIdx === -1) return

    const leavingForward = !event.shiftKey && currentIdx === tabStops.length - 1
    const leavingBackward = event.shiftKey && currentIdx === 0
    if (leavingForward || leavingBackward) {
      selectedId.value = null
      disableRemoveButtonForTab()
    }
  }

  function handleDocumentPointerDown(event: PointerEvent) {
    const path = event.composedPath()
    const removeHost = getRemoveButtonHost()
    if (removeHost && path.includes(removeHost)) {
      pointerTargetingRemove = true
      return
    }
    pointerTargetingRemove = false
    if (options.isModalOpen?.()) return
    if (!listboxRef.value || !path.includes(listboxRef.value)) {
      selectedId.value = null
    }
  }

  function handleDocumentPointerEnd() {
    pointerTargetingRemove = false
  }

  onMounted(() => {
    document.addEventListener('pointerdown', handleDocumentPointerDown, true)
    document.addEventListener('pointerup', handleDocumentPointerEnd, true)
    document.addEventListener('pointercancel', handleDocumentPointerEnd, true)
  })

  onScopeDispose(() => {
    document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
    document.removeEventListener('pointerup', handleDocumentPointerEnd, true)
    document.removeEventListener('pointercancel', handleDocumentPointerEnd, true)
  })

  return {
    listboxRef,
    removeButtonRef,
    selectedId,
    handleListboxFocusOut,
    handleListboxKeydown
  }
}
