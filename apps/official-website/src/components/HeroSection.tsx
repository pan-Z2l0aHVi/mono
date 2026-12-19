import { CosmosCanvas } from '@/components/CosmosCanvas'
import { useSiteTheme } from '@/utils/theme'

export function HeroSection() {
  const { theme } = useSiteTheme()

  return (
    <section id="top" className="site-hero-backdrop relative overflow-hidden pt-28 pb-12 sm:pt-36 sm:pb-16">
      <CosmosCanvas theme={theme} />

      <div className="relative z-10 mx-auto flex max-w-[920px] flex-col items-center px-5 text-center sm:px-8">
        <h1 className="site-hero-title site-reveal text-[var(--site-ink)]">文件留在原地，灵感织成星图</h1>

        <p className="site-reveal site-reveal-delay-1 mt-5 max-w-[54ch] text-base text-[var(--site-ink-secondary)]">
          本地优先的桌面资源库。不搬运、不接管原文件，用语义标签把散落的本地文档与网页连成一座可探索的星图。
        </p>

        <div className="site-reveal site-reveal-delay-2 mt-8 flex flex-wrap items-center justify-center gap-4">
          <a
            href="#download"
            className="site-focus-ring inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--site-accent)] px-7 text-base font-medium text-white no-underline transition-[background-color,transform] duration-150 hover:bg-[var(--site-accent-hover)] active:scale-[0.98]"
          >
            <span>免费下载</span>
            <svg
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
          </a>
        </div>
      </div>
    </section>
  )
}
