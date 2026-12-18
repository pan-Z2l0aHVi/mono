import { useNavigate } from '@tanstack/react-router'

import { useUiStore } from '@/stores/ui'

export function NotFound() {
  const navigate = useNavigate()
  const openSearch = useUiStore(s => s.openSearch)

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <p className="mb-2 font-mono text-6xl font-bold tracking-tight text-(--wui-color-accent)/80 sm:text-7xl">404</p>
      <h1 className="mb-3 text-2xl font-bold tracking-tight text-(--wui-color-text)">页面未找到</h1>
      <p className="mb-8 text-sm leading-relaxed text-(--wui-color-text-secondary)">
        你要找的页面不存在，可能已被移动或链接有误。
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <web-ui-button
          variant="primary"
          className="[--wui-button-cursor:pointer]"
          onClick={() => void navigate({ to: '/home' })}
        >
          返回总览
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={openSearch}>
          搜索文档
        </web-ui-button>
      </div>
    </div>
  )
}
