import { Link } from '@tanstack/react-router'
import { useEffect } from 'react'

export function NotFound() {
  const notFoundTitle = '页面未找到'

  useEffect(() => {
    document.title = `404 · ${notFoundTitle}`
  }, [notFoundTitle])

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-5 py-16 text-center">
      <p className="mb-2 font-mono text-6xl font-bold tracking-tight text-[var(--site-accent)] sm:text-7xl">404</p>
      <h1 className="mb-3 text-2xl font-bold tracking-tight text-[var(--site-ink)]">页面未找到</h1>
      <p className="mb-8 text-sm leading-relaxed text-[var(--site-ink-secondary)]">
        你要找的页面不存在，可能已被移动或链接有误。
      </p>
      <Link
        to="/interweave"
        className="site-focus-ring inline-flex h-10 items-center justify-center rounded-full bg-[var(--site-accent)] px-6 text-sm font-medium text-white no-underline transition-colors duration-150 hover:bg-[var(--site-accent-hover)]"
      >
        返回 Interweave
      </Link>
    </main>
  )
}
