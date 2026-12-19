import { useSiteTheme } from '@/utils/theme'

import { useHeroParallax } from '../-utils/use-scroll-motion'

import { CosmosCanvas } from './CosmosCanvas'

export function HeroSection() {
  const { theme } = useSiteTheme()
  const cosmosLayerRef = useHeroParallax<HTMLDivElement>(0.22)

  return (
    <section
      id="top"
      className="iw-hero-backdrop scroll-mt-16 relative -mt-16 overflow-hidden pt-28 pb-14 sm:pt-40 sm:pb-20"
    >
      <div
        ref={cosmosLayerRef}
        className="pointer-events-none absolute inset-0 will-change-transform"
        aria-hidden="true"
      >
        <CosmosCanvas theme={theme} />
      </div>

      <div className="relative z-10 mx-auto flex max-w-[920px] flex-col items-center px-5 text-center sm:px-8">
        <div className="iw-reveal mb-7 inline-flex items-center gap-2.5 rounded-full bg-[var(--site-accent-soft)] px-4 py-1.5 text-xs font-medium tracking-[0.01em] text-[var(--site-accent)] backdrop-blur-md">
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--site-accent)] opacity-45" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--site-accent)]" />
          </span>
          <span>公开预览版 · 功能持续演进中，欢迎体验与反馈</span>
        </div>

        <h1 className="iw-hero-title iw-reveal text-[var(--site-ink)]">文件留在原地，灵感织成星图</h1>

        <p className="iw-reveal iw-reveal-delay-1 mt-6 max-w-[48ch] text-[18px] leading-[1.5] text-[var(--site-ink-secondary)] sm:text-[21px] sm:leading-[1.45]">
          本地优先的桌面资源库。不搬运、不接管原文件，用语义标签把散落的本地文档与网页连成一座可探索的星图。
        </p>

        <div className="iw-reveal iw-reveal-delay-2 mt-9 flex flex-wrap items-center justify-center gap-4">
          <a href="#download" aria-label="免费下载" className="site-focus-ring inline-flex rounded-full no-underline">
            <web-ui-button
              variant="primary"
              size="48"
              tabIndex={-1}
              aria-hidden="true"
              className="[--wui-button-cursor:pointer] [--wui-button-px:28px] [--wui-font-size:16px] font-medium"
            >
              <span>免费下载</span>
              <svg
                slot="suffix"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12l7 7 7-7" />
              </svg>
            </web-ui-button>
          </a>
        </div>
      </div>
    </section>
  )
}
