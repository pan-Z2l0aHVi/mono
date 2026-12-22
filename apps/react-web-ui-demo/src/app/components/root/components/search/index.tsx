import { createSearchController } from '@greypan/doc-demo-kit'
import { WEB_UI_SEARCH_ITEMS } from '@greypan/doc-demo-kit/web-ui-catalog'
import type { WebUiInput, WebUiPopover } from '@greypan/web-ui'
import { navigatePopoverLinks } from '@greypan/web-ui/components/popover'
import { lucideSearch } from '@greypan/web-ui/icons'
import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from 'react'

import { useLocale } from '@/i18n/locale'

export function Search({
  open,
  onOpenChange,
  controls
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 头部里收纳搜索框与同级控件的容器；搜索上下文以它为准。 */
  controls: RefObject<HTMLElement | null>
}) {
  const { locale } = useLocale()

  const [controller] = useState(() =>
    createSearchController({
      items: WEB_UI_SEARCH_ITEMS,
      onOpenChange: () => {},
      navigateLinks: navigatePopoverLinks
    })
  )

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)

  const setPopoverRef = useCallback(
    (node: WebUiPopover | null) => {
      controller.syncElements({ popover: node })
    },
    [controller]
  )

  const setInputRef = useCallback(
    (node: WebUiInput | null) => {
      controller.syncElements({ input: node })
    },
    [controller]
  )

  const setResultsRef = useCallback(
    (node: HTMLDivElement | null) => {
      controller.syncElements({ results: node })
    },
    [controller]
  )

  useEffect(() => {
    controller.setOnOpenChange(onOpenChange)
  }, [controller, onOpenChange])

  useEffect(() => {
    controller.syncElements({ controls: controls.current })
    controller.syncOpen(open)
  }, [controller, controls, open])

  useEffect(() => () => controller.dispose(), [controller])

  return (
    <div className="relative min-w-0">
      {!open ? (
        <web-ui-tooltip content="搜索" portal>
          <web-ui-button icon aria-label="搜索" onClick={() => controller.openSearch()}>
            <web-ui-icon icon={lucideSearch} />
          </web-ui-button>
        </web-ui-tooltip>
      ) : (
        <web-ui-popover
          ref={setPopoverRef}
          trigger="none"
          placement="bottom-end"
          open={snapshot.popoverOpen}
          className="demo-search-popover"
          onKeyDown={event => controller.handleKeydown(event.nativeEvent)}
        >
          <web-ui-input
            slot="trigger"
            ref={setInputRef}
            value={snapshot.query}
            clearable
            autocomplete="off"
            placeholder="搜索页面和组件"
            aria-label="搜索页面和组件"
            className="w-60 min-w-0 max-w-full [--wui-input-width:100%]"
            onInput={event => controller.setQuery(event.currentTarget.value)}
          >
            <web-ui-icon slot="prefix" icon={lucideSearch} />
          </web-ui-input>
          <div ref={setResultsRef} className="demo-search-results" aria-label="搜索结果" aria-live="polite">
            {snapshot.matches.length ? (
              snapshot.matches.map(item => (
                <Link
                  key={item.path}
                  to={item.path}
                  tabIndex={-1}
                  className="demo-search-link text-sm hover:bg-(--wui-color-state-layer-hover) focus:bg-(--wui-color-state-layer-hover)"
                  onClick={event => controller.handleResultClick(event.nativeEvent)}
                >
                  {locale === 'zh-CN' ? item.zh : item.en}
                </Link>
              ))
            ) : (
              <div className="demo-search-empty">
                <web-ui-empty title="没有匹配结果" />
              </div>
            )}
          </div>
        </web-ui-popover>
      )}
    </div>
  )
}
