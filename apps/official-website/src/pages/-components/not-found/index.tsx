import { Link } from '@tanstack/react-router'

import { usePageHead } from '@/app/page-head'
import { SITE_FOCUS_RING_CLASS } from '@/styles/classes'

export function NotFound() {
  const notFoundTitle = '页面未找到'

  usePageHead({
    title: `404 · ${notFoundTitle}`,
    noIndex: true
  })

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-5 py-16 text-center">
      <p className="mb-2 font-mono text-6xl font-bold tracking-tight text-[var(--site-accent)] sm:text-7xl">404</p>
      <h1 className="mb-3 text-2xl font-bold tracking-tight text-[var(--site-ink)]">页面未找到</h1>
      <p className="mb-8 text-sm leading-relaxed text-[var(--site-ink-secondary)]">
        你要找的页面不存在，可能已被移动或链接有误。
      </p>
      <Link to="/" aria-label="返回首页" className={`${SITE_FOCUS_RING_CLASS} inline-flex rounded-full no-underline`}>
        <web-ui-button
          variant="primary"
          size="40"
          tabIndex={-1}
          aria-hidden="true"
          className="[--wui-button-cursor:pointer] [--wui-button-px:24px] [--wui-font-size:15px] font-medium"
        >
          返回首页
        </web-ui-button>
      </Link>
    </main>
  )
}
