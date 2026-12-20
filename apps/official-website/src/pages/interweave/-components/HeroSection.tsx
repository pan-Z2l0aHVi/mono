import { useSiteTheme } from '@/utils/theme'

import { useHeroParallax } from '../-utils/use-scroll-motion'

import { CosmosCanvas } from './CosmosCanvas'

export function HeroSection() {
  const { theme } = useSiteTheme()
  const cosmosLayerRef = useHeroParallax<HTMLDivElement>(0.22)

  return (
    <section
      id="top"
      className="iw-hero-backdrop scroll-mt-16 relative -mt-16 overflow-hidden pt-32 pb-16 sm:pt-44 sm:pb-24"
    >
      <div
        ref={cosmosLayerRef}
        className="pointer-events-none absolute inset-0 will-change-transform"
        aria-hidden="true"
      >
        <CosmosCanvas theme={theme} />
      </div>

      <div className="relative z-10 mx-auto flex max-w-[920px] flex-col items-center px-5 text-center sm:px-8">
        <div className="iw-reveal mb-7 inline-flex items-center gap-2.5 rounded-full bg-[var(--site-accent-soft)] px-4 py-1.5 text-xs font-medium tracking-[0.02em] text-[var(--site-accent)] backdrop-blur-md">
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--site-accent)] opacity-45" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--site-accent)]" />
          </span>
          <span>公开预览版 · 开源免费</span>
        </div>

        <h1 className="iw-hero-title iw-reveal text-[var(--site-ink)]">文件留在原地，灵感织成星图</h1>

        <p className="iw-reveal iw-reveal-delay-1 mt-6 max-w-[48ch] text-[18px] leading-[1.7] text-[var(--site-ink-secondary)] sm:text-[21px] sm:leading-[1.65]">
          本地文件与网页灵感，尽收一处。不搬运原件，只以标签与星图，织就你的知识秩序。
        </p>

        <div className="iw-reveal iw-reveal-delay-2 mt-10 flex flex-wrap items-center justify-center gap-4">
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

        <p className="iw-reveal iw-reveal-delay-2 mt-6 text-xs tracking-[0.06em] text-[var(--site-ink-muted)] sm:text-[13px]">
          纯本地离线 · 隐私归你 · 原生流畅
        </p>
      </div>
    </section>
  )
}
