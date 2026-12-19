import { useEffect, useRef, useState } from 'react'

import { useSiteLocale } from '@/i18n/locale'
import { buildInterweaveDemoUrl, postInterweaveDemoSettings } from '@/utils/demo-url'
import { useSiteTheme } from '@/utils/theme'

export function LiveDemoSection() {
  const { theme } = useSiteTheme()
  const { locale } = useSiteLocale()
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  // Freeze initial src so subsequent theme/language toggles sync live via postMessage without reloading the iframe.
  const [initialSrc] = useState(() => buildInterweaveDemoUrl(theme, locale, { chrome: 'macos' }))

  // Fullscreen standalone tab omits macOS window chrome inset.
  const fullscreenUrl = buildInterweaveDemoUrl(theme, locale)

  useEffect(() => {
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }, [theme, locale])

  const handleIframeLoad = () => {
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }

  return (
    <section id="demo" className="scroll-mt-20 relative z-10 mx-auto max-w-[1200px] px-4 pb-24 sm:px-8 sm:pb-32">
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-[60ch]">
          <h2 className="site-section-heading text-[var(--site-ink)]">现在就在浏览器里真实体验</h2>
          <p className="mt-2.5 text-base text-[var(--site-ink-secondary)]">
            直接切换资料库、画廊与宇宙星图视图，实时感受零干扰的检索与探索流程。切换官网主题或语言时，演示窗口也会同步响应。
          </p>
        </div>

        <a
          href={fullscreenUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="site-focus-ring inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-full border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-4 text-sm font-medium text-[var(--site-ink)] no-underline transition-[border-color,background-color] duration-150 hover:border-[var(--site-border-strong)] sm:self-auto"
        >
          <span>全屏打开体验</span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </a>
      </div>

      {/* True macOS hidden-titlebar window frame: no separate top bar; traffic lights sit directly inside the sidebar top inset */}
      <div className="site-demo-frame relative overflow-hidden rounded-[20px] border border-[var(--site-border-strong)] bg-[var(--site-bg-elevated)]">
        <div
          className="pointer-events-none absolute top-[20px] left-[22px] z-10 flex items-center gap-2"
          aria-hidden="true"
        >
          <span className="h-3 w-3 rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.16)]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.16)]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.16)]" />
        </div>

        <iframe
          ref={iframeRef}
          src={initialSrc}
          title="Interweave 在线交互演示"
          onLoad={handleIframeLoad}
          className="block h-[560px] w-full border-0 bg-[var(--site-bg)] sm:h-[640px] lg:h-[720px]"
        />
      </div>
    </section>
  )
}
