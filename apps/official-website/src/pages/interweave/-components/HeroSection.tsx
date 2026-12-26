import { lucideDownload } from '@greypan/icons/lucide'

import { useSiteTheme } from '@/utils/theme'

import { SITE_FOCUS_RING_CLASS } from '../-styles/classes'
import { useHeroParallax } from '../-utils/use-scroll-motion'

import { CosmosCanvas } from './CosmosCanvas'

export function HeroSection() {
  const { theme } = useSiteTheme()
  const cosmosLayerRef = useHeroParallax<HTMLDivElement>(0.22)

  return (
    <section
      id="top"
      className="bg-[radial-gradient(ellipse_72%_52%_at_50%_14%,var(--iw-orbit-glow),transparent_72%),radial-gradient(ellipse_52%_44%_at_76%_32%,var(--iw-orbit-secondary),transparent_70%)] scroll-mt-16 relative -mt-16 overflow-hidden pt-32 pb-16 sm:pt-44 sm:pb-24"
    >
      <div
        ref={cosmosLayerRef}
        className="pointer-events-none absolute inset-0 will-change-transform"
        aria-hidden="true"
      >
        <CosmosCanvas theme={theme} />
      </div>

      <div className="relative z-10 mx-auto flex max-w-[920px] flex-col items-center px-5 text-center sm:px-8">
        <div className="animate-iw-fade-up motion-reduce:animate-none mb-7 inline-flex items-center gap-2.5 rounded-full bg-[var(--site-accent-soft)] px-4 py-1.5 text-xs font-medium tracking-[0.02em] text-[var(--site-accent)] backdrop-blur-md">
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--site-accent)] opacity-45" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--site-accent)]" />
          </span>
          <span>公开预览版 · 开源免费</span>
        </div>

        <h1 className="animate-iw-fade-up motion-reduce:animate-none text-[clamp(40px,6.4vw,76px)] font-semibold leading-[1.05] text-balance tracking-[-0.035em] text-[var(--site-ink)]">
          文件留在原地，灵感织成星图
        </h1>

        <p className="animate-iw-fade-up-delay-1 motion-reduce:animate-none mt-6 max-w-[48ch] text-[18px] leading-[1.7] text-[var(--site-ink-secondary)] sm:text-[21px] sm:leading-[1.65]">
          你的私人灵感库，而非传统文件管理器。图像、音视频、文档与网页，以标签与星图自由相连。
        </p>

        <div className="animate-iw-fade-up-delay-2 motion-reduce:animate-none mt-10 flex flex-wrap items-center justify-center gap-4">
          <a
            href="#download"
            aria-label="免费下载"
            className={`${SITE_FOCUS_RING_CLASS} inline-flex rounded-full no-underline`}
          >
            <web-ui-button
              variant="primary"
              size="48"
              tabIndex={-1}
              aria-hidden="true"
              className="[--wui-button-cursor:pointer] [--wui-button-px:28px] [--wui-font-size:16px] font-medium"
            >
              <span>免费下载</span>
              <web-ui-icon slot="suffix" icon={lucideDownload} size={17} aria-hidden="true"></web-ui-icon>
            </web-ui-button>
          </a>
        </div>

        <p className="animate-iw-fade-up-delay-2 motion-reduce:animate-none mt-6 text-xs tracking-[0.06em] text-[var(--site-ink-muted)] sm:text-[13px]">
          离线优先 · 默认私密 · 原生流畅
        </p>
      </div>
    </section>
  )
}
