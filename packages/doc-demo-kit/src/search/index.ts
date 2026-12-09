import { bindExpandingField } from '@greypan/web-ui/expanding-field'

import type { NavSection } from '../nav'

export interface SearchItem {
  path: string
  zh: string
  en: string
  keywords?: string
}

/** 将任意导航树展平为搜索索引条目。 */
export function createNavSearchItems<Id extends string>(sections: readonly NavSection<Id>[]): SearchItem[] {
  return sections.flatMap(section =>
    section.items.map(item => ({
      path: item.path,
      zh: item.label,
      en: item.label,
      keywords: item.zhName
    }))
  )
}

/** 搜索导航项目；空查询不产生结果。支持传入平铺 `items` 与可选导航树 `sections`。 */
export function searchNavigation<Id extends string = never>(
  query: string,
  items: readonly SearchItem[],
  sections?: readonly NavSection<Id>[]
): SearchItem[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  const corpus = sections ? [...items, ...createNavSearchItems(sections)] : items
  return corpus.filter(item =>
    [item.zh, item.en, item.keywords].some(value => value?.toLocaleLowerCase().includes(needle))
  )
}

export interface SearchUpdatableElement extends HTMLElement {
  readonly updateComplete?: Promise<unknown>
}

export interface SearchElements {
  controls?: HTMLElement | null
  input?: SearchUpdatableElement | null
  popover?: SearchUpdatableElement | null
  results?: HTMLElement | null
}

export interface SearchSnapshot {
  readonly open: boolean
  readonly query: string
  readonly displayQuery: string
  readonly panelOpen: boolean
  readonly hasQuery: boolean
  readonly popoverOpen: boolean
  readonly matches: readonly SearchItem[]
}

export interface SearchControllerOptions {
  /** 搜索条目源：支持静态列表或每次重算时读取的 getter（如从路由器实时读取）。 */
  items: readonly SearchItem[] | (() => readonly SearchItem[])
  onOpenChange: (open: boolean) => void
  navigateLinks?: (event: KeyboardEvent, input: HTMLElement, links: readonly HTMLAnchorElement[]) => boolean | void
}

export interface SearchController {
  readonly getSnapshot: () => SearchSnapshot
  readonly subscribe: (listener: () => void) => () => void
  setOnOpenChange(handler: (open: boolean) => void): void
  syncOpen(open: boolean): void
  syncElements(elements: SearchElements): void
  openSearch(): void
  setQuery(value: string): void
  handleKeydown(event: KeyboardEvent): void
  handleResultClick(event: MouseEvent): void
  dispose(): void
}

const ESCAPE_KEY = 'Escape'
const ARROW_DOWN_KEY = 'ArrowDown'

/**
 * demo 头部搜索栏的共享状态机与交互控制器：
 * 统一持有 query/displayQuery/panelOpen 状态、expanding-field 焦点/外点/Escape 策略、
 * 结果面板键盘导航与点击收起判定。宿主仅保留薄视图与框架事件绑定。
 */
export function createSearchController(options: SearchControllerOptions): SearchController {
  const { items } = options
  const readItems: () => readonly SearchItem[] = typeof items === 'function' ? items : () => items
  const listeners = new Set<() => void>()
  let onOpenChange = options.onOpenChange

  let open = false
  let query = ''
  let displayQuery = ''
  let panelOpen = true
  let focusGeneration = 0
  let panelFocusGeneration = 0
  let pendingPanelRafId: number | null = null

  function cancelPendingPanelFocus() {
    panelFocusGeneration++
    if (pendingPanelRafId !== null) {
      cancelAnimationFrame(pendingPanelRafId)
      pendingPanelRafId = null
    }
  }

  let controlsEl: HTMLElement | null = null
  let inputEl: SearchUpdatableElement | null = null
  let popoverEl: SearchUpdatableElement | null = null
  let resultsEl: HTMLElement | null = null

  let snapshot: SearchSnapshot = computeSnapshot()

  const expandingField = bindExpandingField({
    close: () => onOpenChange(false)
  })

  function computeSnapshot(): SearchSnapshot {
    const hasQuery = query.trim().length > 0
    return Object.freeze({
      open,
      query,
      displayQuery,
      panelOpen,
      hasQuery,
      popoverOpen: open && panelOpen && hasQuery,
      matches: Object.freeze(searchNavigation(displayQuery, readItems()))
    })
  }

  function emit() {
    snapshot = computeSnapshot()
    for (const listener of listeners) listener()
  }

  function focusInputWhenReady() {
    const element = inputEl
    if (!open || !element) return
    const generation = ++focusGeneration
    const done = element.updateComplete ?? Promise.resolve()
    void done.then(() => {
      if (generation !== focusGeneration || !open || element !== inputEl) return
      element.focus()
    })
  }

  return {
    getSnapshot: () => snapshot,

    subscribe: listener => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    setOnOpenChange(handler) {
      onOpenChange = handler
    },

    syncOpen(nextOpen) {
      if (nextOpen === open) return
      open = nextOpen
      focusGeneration++
      cancelPendingPanelFocus()
      emit()
      if (open) focusInputWhenReady()
    },

    syncElements(elements) {
      if ('controls' in elements) {
        controlsEl = elements.controls ?? null
        expandingField.attachControls(controlsEl)
      }
      if ('input' in elements) {
        const nextInput = elements.input ?? null
        const changed = nextInput !== inputEl
        inputEl = nextInput
        if (changed) {
          focusGeneration++
          cancelPendingPanelFocus()
        }
        expandingField.attachField(inputEl)
        if (changed && open && inputEl) focusInputWhenReady()
      }
      if ('popover' in elements) {
        const nextPopover = elements.popover ?? null
        if (nextPopover !== popoverEl) cancelPendingPanelFocus()
        popoverEl = nextPopover
      }
      if ('results' in elements) {
        const nextResults = elements.results ?? null
        if (nextResults !== resultsEl) cancelPendingPanelFocus()
        resultsEl = nextResults
      }
    },

    openSearch() {
      if (!panelOpen) {
        panelOpen = true
        emit()
      }
      onOpenChange(true)
    },

    setQuery(value) {
      cancelPendingPanelFocus()
      query = value
      if (value.trim()) displayQuery = value
      panelOpen = true
      emit()
    },

    handleKeydown(event) {
      const target = event.target as HTMLElement | null
      const links = [...(resultsEl?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])]
      if (event.key === ESCAPE_KEY) {
        // 搜索结果链接上的 Escape 只收起结果面板；输入框本体的 Escape 由 expandingField 关闭整个搜索。
        if (target?.closest('a[href]')) {
          event.preventDefault()
          event.stopPropagation()
          cancelPendingPanelFocus()
          if (panelOpen) {
            panelOpen = false
            emit()
          }
          inputEl?.focus()
        }
        return
      }
      if (event.key === ARROW_DOWN_KEY && target === inputEl && !panelOpen && snapshot.hasQuery) {
        event.preventDefault()
        panelOpen = true
        emit()
        cancelPendingPanelFocus()
        const gen = panelFocusGeneration
        const activeInput = inputEl
        const activePopover = popoverEl
        const activeResults = resultsEl
        const isCurrent = () =>
          gen === panelFocusGeneration &&
          open &&
          panelOpen &&
          inputEl === activeInput &&
          popoverEl === activePopover &&
          resultsEl === activeResults
        pendingPanelRafId = requestAnimationFrame(() => {
          pendingPanelRafId = null
          if (!isCurrent()) return
          const done = activePopover?.updateComplete ?? Promise.resolve()
          void done.then(() => {
            if (!isCurrent()) return
            pendingPanelRafId = requestAnimationFrame(() => {
              pendingPanelRafId = null
              if (!isCurrent()) return
              if (document.activeElement === activeInput) {
                activeResults?.querySelector<HTMLAnchorElement>('a[href]')?.focus()
              }
            })
          })
        })
        return
      }
      if (inputEl && options.navigateLinks) {
        options.navigateLinks(event, inputEl, links)
      }
    },

    handleResultClick(event) {
      if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        onOpenChange(false)
      }
    },

    dispose() {
      open = false
      focusGeneration++
      cancelPendingPanelFocus()
      expandingField.dispose()
      controlsEl = null
      inputEl = null
      popoverEl = null
      resultsEl = null
      listeners.clear()
      snapshot = computeSnapshot()
    }
  }
}
