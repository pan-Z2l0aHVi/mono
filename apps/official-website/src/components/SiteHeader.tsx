import { useEffect, useState } from 'react'

import { useSiteLocale } from '@/i18n/locale'
import { useSiteTheme } from '@/utils/theme'

export function SiteHeader() {
  const { locale, setLocale } = useSiteLocale()
  const { theme, toggleTheme } = useSiteTheme()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const nextLocale = locale === 'zh-CN' ? 'en' : 'zh-CN'
  const logoSrc = `${import.meta.env.BASE_URL}interweave-logo.png`

  return (
    <header
      className={`fixed inset-x-0 top-0 z-40 border-b transition-[background-color,border-color,backdrop-filter] duration-200 ${
        scrolled
          ? 'border-[var(--site-border)] bg-[var(--site-bg-header)] backdrop-blur-xl'
          : 'border-transparent bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-4 px-5 sm:px-8">
        <a
          href="#top"
          className="site-focus-ring flex shrink-0 items-center gap-2.5 rounded-lg text-[18px] font-semibold tracking-[-0.02em] text-[var(--site-ink)] no-underline"
        >
          <img src={logoSrc} alt="" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" />
          <span>Interweave</span>
        </a>

        <nav aria-label="主导航" className="hidden items-center gap-7 md:flex">
          <a
            href="#demo"
            className="site-focus-ring rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            在线体验
          </a>
          <a
            href="#highlights"
            className="site-focus-ring rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            核心特性
          </a>
          <a
            href="#download"
            className="site-focus-ring rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            下载
          </a>
          <a
            href="#faq"
            className="site-focus-ring rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            常见问题
          </a>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setLocale(nextLocale)}
            aria-label={locale === 'zh-CN' ? '切换到英文' : 'Switch to Chinese'}
            className="site-focus-ring inline-flex h-9 items-center justify-center rounded-full border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-3 text-sm font-medium text-[var(--site-ink)] transition-[border-color,background-color] duration-150 hover:border-[var(--site-border-strong)]"
          >
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            className="site-focus-ring inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--site-border)] bg-[var(--site-bg-elevated)] text-[var(--site-ink)] transition-[border-color,background-color] duration-150 hover:border-[var(--site-border-strong)]"
          >
            {theme === 'dark' ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          <a
            href="#download"
            className="site-focus-ring hidden h-9 items-center justify-center rounded-full bg-[var(--site-accent)] px-4 text-sm font-medium text-white no-underline transition-colors duration-150 hover:bg-[var(--site-accent-hover)] sm:inline-flex"
          >
            立即下载
          </a>
        </div>
      </div>
    </header>
  )
}
