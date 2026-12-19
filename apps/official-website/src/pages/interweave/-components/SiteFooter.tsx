import { useSiteLocale } from '@/i18n/locale'
import { useSiteTheme } from '@/utils/theme'

import { buildInterweaveDemoUrl } from '../-utils/demo-url'
import { RELEASES_FALLBACK_URL, REPO_URL } from '../-utils/releases'

export function SiteFooter() {
  const { theme } = useSiteTheme()
  const { locale } = useSiteLocale()
  const demoUrl = buildInterweaveDemoUrl(theme, locale)
  const logoSrc = `${import.meta.env.BASE_URL}interweave/logo.png`

  return (
    <footer className="border-t border-[var(--site-border)] py-12">
      <div className="mx-auto flex max-w-[1160px] flex-col gap-6 px-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5 text-sm text-[var(--site-ink-secondary)]">
          <img src={logoSrc} alt="" width={22} height={22} className="h-[22px] w-[22px] object-contain" />
          <span className="font-semibold text-[var(--site-ink)]">Interweave</span>
          <span className="text-[var(--site-ink-muted)]">·</span>
          <span>本地优先的桌面资源库</span>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm text-[var(--site-ink-secondary)]">
          <a
            href={demoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="site-focus-ring rounded-md no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            在线演示
          </a>
          <a
            href={RELEASES_FALLBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="site-focus-ring rounded-md no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            GitHub Releases
          </a>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="site-focus-ring rounded-md no-underline transition-colors duration-150 hover:text-[var(--site-ink)]"
          >
            GitHub 源码
          </a>
        </div>
      </div>
    </footer>
  )
}
