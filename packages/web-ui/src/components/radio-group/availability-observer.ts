import type { ReactiveController, ReactiveControllerHost } from 'lit'

export const AVAILABILITY_ATTRIBUTES = [
  'hidden',
  'inert',
  'aria-hidden',
  'style',
  'class',
  'open',
  'popover',
  'slot'
] as const

interface DocumentAvailabilityObserver {
  readonly subscribers: Set<() => void>
  readonly mediaQueries: Map<string, MediaQueryList>
  readonly observer: MutationObserver
  readonly view: Window
  readonly notify: () => void
  readonly refreshMediaQueries: () => void
  readonly handleStylesheetLoad: (event: Event) => void
  readonly handleTabKeydown: (event: KeyboardEvent) => void
}

const documentAvailabilityObservers = new WeakMap<Document, DocumentAvailabilityObserver>()

function subscribeToDocumentAvailability(document: Document, callback: () => void): () => void {
  const view = document.defaultView
  if (!view) return () => {}

  let state = documentAvailabilityObservers.get(document)
  if (!state) {
    const subscribers = new Set<() => void>()
    const mediaQueries = new Map<string, MediaQueryList>()
    const notify = () => subscribers.forEach(subscriber => subscriber())
    const subscribeMediaQuery = (query: string) => {
      const normalized = query.trim()
      if (!normalized || normalized === 'all' || mediaQueries.has(normalized)) return
      try {
        const mediaQuery = view.matchMedia(normalized)
        mediaQuery.addEventListener('change', notify)
        mediaQueries.set(normalized, mediaQuery)
      } catch {
        // Invalid or unsupported media syntax cannot change computed visibility.
      }
    }
    const scanRules = (rules: CSSRuleList, visited = new Set<CSSStyleSheet>()) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSMediaRule) subscribeMediaQuery(rule.conditionText)
        if (rule instanceof CSSImportRule && rule.styleSheet && !visited.has(rule.styleSheet)) {
          visited.add(rule.styleSheet)
          subscribeMediaQuery(rule.media.mediaText)
          try {
            scanRules(rule.styleSheet.cssRules, visited)
          } catch {
            // Cross-origin stylesheets may hide their rules from the current document.
          }
        }
        if ('cssRules' in rule) {
          try {
            scanRules((rule as CSSGroupingRule).cssRules, visited)
          } catch {
            // Some grouping rules expose inaccessible imported rules.
          }
        }
      }
    }
    const refreshMediaQueries = () => {
      for (const mediaQuery of mediaQueries.values()) mediaQuery.removeEventListener('change', notify)
      mediaQueries.clear()
      for (const styleSheet of Array.from(document.styleSheets)) {
        subscribeMediaQuery(styleSheet.media.mediaText)
        try {
          scanRules(styleSheet.cssRules, new Set([styleSheet]))
        } catch {
          // Cross-origin stylesheets may hide their rules from the current document.
        }
      }
    }
    const handleStylesheetLoad = (event: Event) => {
      const target = event.target
      if (!(target instanceof HTMLLinkElement) || !target.relList.contains('stylesheet')) return
      refreshMediaQueries()
      notify()
    }
    // CSSStyleSheet has no rule-change event. Refresh before the browser's Tab
    // default action so CSSOM-only visibility changes cannot strand the group.
    const handleTabKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        refreshMediaQueries()
        notify()
      }
    }
    const observer = new MutationObserver(() => {
      refreshMediaQueries()
      notify()
    })
    const styleRoot = document.head ?? document.documentElement
    observer.observe(styleRoot, { attributes: true, childList: true, characterData: true, subtree: true })
    view.addEventListener('resize', notify)
    document.addEventListener('load', handleStylesheetLoad, true)
    document.addEventListener('keydown', handleTabKeydown, true)
    state = {
      subscribers,
      mediaQueries,
      observer,
      view,
      notify,
      refreshMediaQueries,
      handleStylesheetLoad,
      handleTabKeydown
    }
    documentAvailabilityObservers.set(document, state)
    refreshMediaQueries()
  }

  state.subscribers.add(callback)
  return () => {
    const current = documentAvailabilityObservers.get(document)
    if (!current) return
    current.subscribers.delete(callback)
    if (current.subscribers.size > 0) return
    current.observer.disconnect()
    current.view.removeEventListener('resize', current.notify)
    document.removeEventListener('load', current.handleStylesheetLoad, true)
    document.removeEventListener('keydown', current.handleTabKeydown, true)
    for (const mediaQuery of current.mediaQueries.values()) mediaQuery.removeEventListener('change', current.notify)
    current.mediaQueries.clear()
    documentAvailabilityObservers.delete(document)
  }
}

function getComposedAncestors(element: Element): Element[] {
  const ancestors: Element[] = []
  const visited = new Set<Element>()
  let current: Element | null = element

  while (current && !visited.has(current)) {
    visited.add(current)
    ancestors.push(current)
    const root = current.getRootNode()
    current = current.assignedSlot ?? current.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }

  return ancestors
}

/**
 * 判断元素或其任意组合祖先是否处于不可见 / 惰性状态（`hidden`、`inert`、`aria-hidden`、
 * 折叠的 `<details>`、`visibility: hidden/collapse`、`display: none`、`content-visibility: hidden`）。
 */
export function isElementHiddenOrInert(element: Element): boolean {
  const ancestors = getComposedAncestors(element)
  const isInVisibleSummary = (details: Element) => {
    const summary = [...details.children].find(child => child.localName === 'summary')
    return summary !== undefined && ancestors.includes(summary)
  }
  if (
    ancestors.some(
      ancestor =>
        ancestor.hasAttribute('hidden') ||
        ancestor.hasAttribute('inert') ||
        ancestor.getAttribute('aria-hidden')?.toLowerCase() === 'true' ||
        (ancestor.localName === 'details' && !ancestor.hasAttribute('open') && !isInVisibleSummary(ancestor))
    )
  ) {
    return true
  }

  const view = element.ownerDocument.defaultView
  if (!view) return false
  const visibility = view.getComputedStyle(element).visibility
  if (visibility === 'hidden' || visibility === 'collapse') return true

  for (const ancestor of ancestors) {
    const style = view.getComputedStyle(ancestor)
    if (style.display === 'none' || style.getPropertyValue('content-visibility') === 'hidden') {
      return true
    }
  }
  return false
}

/**
 * 监听宿主及其组合祖先、文档样式表/媒体查询的可用性变化，触发单选组重新计算 roving tabindex。
 * 私有同级模块，仅服务 `web-ui-radio-group`。
 */
export class AvailabilityObserverController implements ReactiveController {
  private _observer: MutationObserver | null = null
  private _resizeObserver: ResizeObserver | null = null
  private _toggleTargets = new Set<Element>()
  private _slotTargets = new Set<Element>()
  private _unsubscribeDocument: (() => void) | null = null

  private readonly _handleToggle = () => this._onChange()
  private readonly _handleSlotChange = () => {
    this._observeAncestors()
    this._onChange()
  }

  constructor(
    private readonly _host: HTMLElement & ReactiveControllerHost,
    private readonly _onChange: () => void
  ) {
    _host.addController(this)
  }

  hostConnected() {
    this._observeAncestors()
    this._unsubscribeDocument?.()
    this._unsubscribeDocument = subscribeToDocumentAvailability(this._host.ownerDocument, this._onChange)
  }

  hostDisconnected() {
    this._observer?.disconnect()
    this._observer = null
    this._resizeObserver?.disconnect()
    this._resizeObserver = null
    this._syncToggleTargets([])
    this._syncSlotTargets([])
    this._unsubscribeDocument?.()
    this._unsubscribeDocument = null
  }

  private _observeAncestors() {
    this._observer?.disconnect()
    this._observer = null
    this._resizeObserver?.disconnect()
    this._resizeObserver = null

    const ancestors = getComposedAncestors(this._host)
    this._syncToggleTargets(ancestors)
    this._syncSlotTargets(ancestors)
    if (ancestors.length === 0) return

    this._observer = new MutationObserver(records => {
      if (records.some(record => record.attributeName === 'popover' || record.attributeName === 'slot')) {
        this._observeAncestors()
      }
      this._onChange()
    })
    for (const ancestor of ancestors) {
      this._observer.observe(ancestor, {
        attributes: true,
        attributeFilter: [...AVAILABILITY_ATTRIBUTES]
      })
    }

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._onChange())
      for (const ancestor of ancestors) this._resizeObserver.observe(ancestor)
    }
  }

  private _syncToggleTargets(ancestors: readonly Element[]) {
    for (const target of this._toggleTargets) {
      target.removeEventListener('toggle', this._handleToggle)
    }
    this._toggleTargets.clear()

    for (const ancestor of ancestors) {
      if (!ancestor.hasAttribute('popover')) continue
      ancestor.addEventListener('toggle', this._handleToggle)
      this._toggleTargets.add(ancestor)
    }
  }

  private _syncSlotTargets(ancestors: readonly Element[]) {
    for (const target of this._slotTargets) {
      target.removeEventListener('slotchange', this._handleSlotChange)
    }
    this._slotTargets.clear()

    for (const ancestor of ancestors) {
      if (ancestor.localName !== 'slot') continue
      ancestor.addEventListener('slotchange', this._handleSlotChange)
      this._slotTargets.add(ancestor)
    }
  }
}
