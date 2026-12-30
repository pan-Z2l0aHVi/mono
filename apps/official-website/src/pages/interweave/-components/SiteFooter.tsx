import { lucideArrowUpRight } from '@greypan/icons/lucide'

import { useSiteLocale } from '@/i18n/locale'
import { interweaveImageUrl } from '@/utils/media'
import { useSiteTheme } from '@/utils/theme'

import { SITE_FOCUS_RING_CLASS } from '../-styles/classes'
import { buildInterweaveDemoUrl } from '../-utils/demo-url'
import { RELEASES_FALLBACK_URL, REPO_URL } from '../-utils/releases'

export function SiteFooter() {
  const { theme } = useSiteTheme()
  const { locale } = useSiteLocale()
  const demoUrl = buildInterweaveDemoUrl(theme, locale)
  const logoSrc = interweaveImageUrl('logo.png', 20)

  return (
    <footer className="bg-[var(--site-bg-elevated)] py-10">
      <div className="mx-auto flex max-w-[1160px] flex-col gap-5 px-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5 text-[13px] text-[var(--site-ink-secondary)]">
          <img
            src={logoSrc}
            alt=""
            width={20}
            height={20}
            loading="lazy"
            decoding="async"
            className="h-5 w-5 object-contain"
          />
          <span className="font-semibold text-[var(--site-ink)]">Interweave</span>
          <span className="text-[var(--site-ink-muted)]">·</span>
          <span>轻量、离线、隐私优先的资源库</span>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-[13px] text-[var(--site-ink-secondary)]">
          <a
            href={demoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${SITE_FOCUS_RING_CLASS} inline-flex items-center gap-1 rounded-md no-underline transition-colors duration-150 hover:text-[var(--site-ink)] hover:underline`}
          >
            <span>在线演示</span>
            <web-ui-icon icon={lucideArrowUpRight} size={14} aria-hidden="true"></web-ui-icon>
          </a>
          <a
            href={RELEASES_FALLBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`${SITE_FOCUS_RING_CLASS} inline-flex items-center gap-1 rounded-md no-underline transition-colors duration-150 hover:text-[var(--site-ink)] hover:underline`}
          >
            <span>Release</span>
            <web-ui-icon icon={lucideArrowUpRight} size={14} aria-hidden="true"></web-ui-icon>
          </a>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`${SITE_FOCUS_RING_CLASS} inline-flex items-center gap-1 rounded-md no-underline transition-colors duration-150 hover:text-[var(--site-ink)] hover:underline`}
          >
            <span>GitHub 源码</span>
            <web-ui-icon icon={lucideArrowUpRight} size={14} aria-hidden="true"></web-ui-icon>
          </a>
        </div>
      </div>
    </footer>
  )
}
