import { lucideDownload, lucideLanguages, lucideMoon, lucideSun } from '@greypan/icons/lucide'
import { octiconMarkGithub24 } from '@greypan/icons/octicon'
import type { WebUiSelect } from '@greypan/web-ui'
import type { ChangeEvent } from 'react'

import { useSiteLocale } from '@/i18n/locale'
import { interweaveImageUrl } from '@/utils/media'
import { useSiteTheme } from '@/utils/theme'

import { SITE_FOCUS_RING_CLASS } from '../-styles/classes'
import { REPO_URL } from '../-utils/releases'

const ZH_CN_LABEL = /* @wc-ignore */ '简体中文'
const EN_LABEL = 'English'

export function SiteHeader() {
  const { locale, setLocale } = useSiteLocale()
  const { theme, toggleTheme } = useSiteTheme()

  const logoSrc = interweaveImageUrl('logo.png', 28)

  const updateLocale = (event: ChangeEvent<WebUiSelect>) => {
    const next = event.currentTarget.value
    if (next === 'zh-CN' || next === 'en') {
      setLocale(next)
    }
  }

  return (
    <div slot="header" className="w-full">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-8">
        <a
          href="#top"
          className={`${SITE_FOCUS_RING_CLASS} flex shrink-0 items-center gap-2.5 rounded-lg text-[18px] font-semibold tracking-[-0.02em] text-[var(--site-ink)] no-underline`}
        >
          <img src={logoSrc} alt="" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" />
          <span>Interweave</span>
          <span className="hidden items-center rounded-full bg-[var(--site-accent-soft)] px-2.5 py-1 text-[11px] font-medium leading-none tracking-[0.01em] text-[var(--site-accent)] sm:inline-flex">
            预览版
          </span>
        </a>

        <nav aria-label="主导航" className="hidden items-center md:flex md:gap-5 lg:gap-7">
          <a
            href="#demo"
            className={`${SITE_FOCUS_RING_CLASS} shrink-0 whitespace-nowrap rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]`}
          >
            体验
          </a>
          <a
            href="#why"
            className={`${SITE_FOCUS_RING_CLASS} shrink-0 whitespace-nowrap rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]`}
          >
            理念
          </a>
          <a
            href="#highlights"
            className={`${SITE_FOCUS_RING_CLASS} shrink-0 whitespace-nowrap rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]`}
          >
            特性
          </a>
          <a
            href="#roadmap"
            className={`${SITE_FOCUS_RING_CLASS} shrink-0 whitespace-nowrap rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]`}
          >
            路线
          </a>
          <a
            href="#download"
            className={`${SITE_FOCUS_RING_CLASS} shrink-0 whitespace-nowrap rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]`}
          >
            下载
          </a>
          <a
            href="#faq"
            className={`${SITE_FOCUS_RING_CLASS} shrink-0 whitespace-nowrap rounded-md text-sm font-medium text-[var(--site-ink-secondary)] no-underline transition-colors duration-150 hover:text-[var(--site-ink)]`}
          >
            问答
          </a>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            className={`${SITE_FOCUS_RING_CLASS} inline-flex rounded-full no-underline`}
          >
            <web-ui-button
              icon
              variant="ghost"
              tabIndex={-1}
              aria-hidden="true"
              className="[--wui-button-cursor:pointer]"
            >
              <web-ui-icon icon={octiconMarkGithub24} size={18} aria-hidden="true"></web-ui-icon>
            </web-ui-button>
          </a>

          <web-ui-button
            icon
            className="[--wui-button-cursor:pointer]"
            aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            onClick={toggleTheme}
          >
            <web-ui-icon icon={theme === 'dark' ? lucideSun : lucideMoon} size={18} aria-hidden="true"></web-ui-icon>
          </web-ui-button>

          <web-ui-select icon value={locale} aria-label="全局语言" onChange={updateLocale}>
            <web-ui-icon slot="trigger" icon={lucideLanguages} size={18}></web-ui-icon>
            <web-ui-option value="zh-CN" label={ZH_CN_LABEL}>
              {ZH_CN_LABEL}
            </web-ui-option>
            <web-ui-option value="en" label={EN_LABEL}>
              {EN_LABEL}
            </web-ui-option>
          </web-ui-select>

          <a
            href="#download"
            aria-label="免费下载"
            className={`${SITE_FOCUS_RING_CLASS} hidden rounded-full no-underline sm:inline-flex`}
          >
            <web-ui-button
              variant="primary"
              size="36"
              tabIndex={-1}
              aria-hidden="true"
              className="[--wui-button-cursor:pointer] [--wui-button-px:16px] font-medium"
            >
              <span>免费下载</span>
              <web-ui-icon slot="suffix" icon={lucideDownload} size={15} aria-hidden="true"></web-ui-icon>
            </web-ui-button>
          </a>
        </div>
      </div>
    </div>
  )
}
