import { useEffect, useRef, useState, type CSSProperties } from 'react'

import { useSiteLocale } from '@/i18n/locale'
import { useSiteTheme } from '@/utils/theme'

import { SITE_FOCUS_RING_CLASS } from '../-styles/classes'
import { buildInterweaveDemoUrl, postInterweaveDemoSettings } from '../-utils/demo-url'
import { MAX_HEIGHT, MIN_HEIGHT, MIN_WIDTH, type ResizeEdge, useResizableFrame } from '../-utils/use-resizable-frame'

import { InterweaveWindowSkeleton } from './InterweaveWindowSkeleton'

export function LiveDemoSection() {
  const { theme } = useSiteTheme()
  const { locale } = useSiteLocale()
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  const {
    stageRef,
    frameRef,
    customWidth,
    customHeight,
    displayedWidth,
    ariaWidthValue,
    ariaWidthMax,
    activeEdge,
    isDragging,
    isResized,
    startResize,
    handleLostPointerCapture,
    handleResizeKeyDown,
    resetSize
  } = useResizableFrame()

  // Freeze initial src so subsequent theme/language toggles sync live via postMessage without reloading the iframe.
  const [initialSrc] = useState(() => {
    const isMobileViewport =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 639px)').matches
    return buildInterweaveDemoUrl(theme, locale, isMobileViewport ? {} : { chrome: 'macos' })
  })
  const [iframeLoaded, setIframeLoaded] = useState(false)

  useEffect(() => {
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }, [theme, locale])

  const handleIframeLoad = () => {
    setIframeLoaded(true)
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }

  const barTrackClass = (edge: ResizeEdge) =>
    activeEdge === edge
      ? 'bg-[var(--wui-color-state-layer-active)]'
      : 'bg-transparent hover:bg-[var(--wui-color-state-layer-hover)] active:bg-[var(--wui-color-state-layer-active)]'

  const verticalGripClass = (edge: ResizeEdge) =>
    activeEdge === edge
      ? 'h-12 bg-[var(--site-ink)]'
      : 'h-9 bg-[var(--site-ink-muted)]/60 group-hover:h-11 group-hover:bg-[var(--site-ink-secondary)] group-active:bg-[var(--site-ink)]'

  const horizontalGripClass = (edge: ResizeEdge) =>
    activeEdge === edge
      ? 'w-14 bg-[var(--site-ink)]'
      : 'w-10 bg-[var(--site-ink-muted)]/60 group-hover:w-12 group-hover:bg-[var(--site-ink-secondary)] group-active:bg-[var(--site-ink)]'

  const cornerGripClass = (edge: ResizeEdge) =>
    activeEdge === edge
      ? 'text-[var(--site-ink)]'
      : 'text-[var(--site-ink-muted)]/65 group-hover:text-[var(--site-ink-secondary)] group-active:text-[var(--site-ink)]'

  return (
    <section id="demo" className="scroll-mt-20 relative z-10 mx-auto max-w-[1280px] px-4 pb-20 sm:px-10 sm:pb-28">
      <div className="mb-5 flex min-h-9 flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <p className="text-sm leading-relaxed text-[var(--site-ink-secondary)]">
            直接在这里试用：拖动窗口边缘或底角，体验宽屏桌面与窄窗侧栏的自适应切换；支持纯键盘操作。
          </p>
          <ul
            aria-label="常用键盘操作"
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--site-ink-muted)]"
          >
            <li className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--site-ink-secondary)]">
                Tab
              </kbd>
              <span>切换焦点</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--site-ink-secondary)]">
                ↑ ↓
              </kbd>
              <span>移动选中</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--site-ink-secondary)]">
                Space
              </kbd>
              <span>预览、播控或滚屏</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--site-ink-secondary)]">
                长按 Space
              </kbd>
              <span>列表呼出菜单</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--site-ink-secondary)]">
                ← →
              </kbd>
              <span>预览快退/快进（边缘调宽）</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--site-ink-secondary)]">
                Esc
              </kbd>
              <span>关闭或退出</span>
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isResized && displayedWidth !== null && (
            <span className="tabular-nums hidden text-sm text-[var(--site-ink-muted)] sm:inline">
              {`${displayedWidth} × ${customHeight}`}
            </span>
          )}

          {isResized && (
            <web-ui-button
              variant="secondary"
              size="36"
              onClick={resetSize}
              className="hidden [--wui-button-cursor:pointer] [--wui-button-px:14px] font-medium sm:inline-flex"
            >
              恢复默认
            </web-ui-button>
          )}
        </div>
      </div>

      {/* Resizable stage container: reserve 28px bottom space for the 8px gap + 20px resize bar */}
      <div ref={stageRef} className="flex w-full justify-center sm:pb-7">
        {/* True macOS hidden-titlebar window frame: 32px outer concentric radius (24px sidebar radius + 8px inset) */}
        <div
          ref={frameRef}
          style={
            {
              '--demo-w': customWidth !== null ? `${customWidth}px` : '100%',
              '--demo-h': `${customHeight}px`
            } as CSSProperties
          }
          data-demo-frame
          className={`shadow-(--iw-window-shadow) relative h-[var(--demo-h)] w-[var(--demo-w)] max-w-full rounded-[32px] border border-[var(--site-border-strong)] bg-[var(--site-bg-elevated)] ${
            isDragging ? 'select-none' : 'transition-[width,height] duration-200 ease-out'
          }`}
        >
          {/* Clipped inner viewport matching exact 32px concentric macOS radius */}
          <div className="relative h-full w-full overflow-hidden rounded-[31px]">
            <div
              className="pointer-events-none absolute top-[20px] left-[22px] z-20 hidden items-center gap-2 sm:flex"
              aria-hidden="true"
            >
              <span className="h-3 w-3 rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.16)]" />
              <span className="h-3 w-3 rounded-full bg-[#febc2e] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.16)]" />
              <span className="h-3 w-3 rounded-full bg-[#28c840] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.16)]" />
            </div>

            {/* Loading skeleton + web-ui-spinner overlay until iframe finishes loading */}
            <div
              role={iframeLoaded ? undefined : 'status'}
              aria-hidden={iframeLoaded}
              className={`absolute inset-0 z-10 flex items-center justify-center bg-[var(--site-bg)] transition-opacity duration-300 ${
                iframeLoaded ? 'pointer-events-none opacity-0' : 'opacity-100'
              }`}
            >
              <div className="absolute inset-0">
                <InterweaveWindowSkeleton />
              </div>

              <div className="relative z-10 flex items-center justify-center rounded-2xl border border-[var(--site-border)] bg-[var(--site-bg-elevated)]/88 px-6 py-4 shadow-sm backdrop-blur-md">
                <web-ui-spinner
                  size={28}
                  description="正在加载交互演示…"
                  aria-label="正在加载交互演示"
                ></web-ui-spinner>
              </div>
            </div>

            <iframe
              ref={iframeRef}
              src={initialSrc}
              title="Interweave 在线交互演示"
              onLoad={handleIframeLoad}
              className={`block h-full w-full overscroll-x-contain border-0 bg-transparent ${isDragging ? 'pointer-events-none' : ''}`}
            />
          </div>

          {/* Left, right & bottom full-length resize bars (8px outside frame edge) */}
          {(
            [
              {
                edge: 'left' as const,
                orientation: 'vertical' as const,
                label: '拖曳调整窗口宽度',
                min: MIN_WIDTH,
                max: ariaWidthMax,
                now: ariaWidthValue,
                trackPos: 'inset-y-0 right-[calc(100%+8px)] w-5 cursor-ew-resize',
                gripWrap: 'flex items-center gap-[3px]',
                gripLine: `w-[3px] rounded-full transition-[background-color,height] duration-150 ${verticalGripClass('left')}`
              },
              {
                edge: 'right' as const,
                orientation: 'vertical' as const,
                label: '拖曳调整窗口宽度',
                min: MIN_WIDTH,
                max: ariaWidthMax,
                now: ariaWidthValue,
                trackPos: 'inset-y-0 left-[calc(100%+8px)] w-5 cursor-ew-resize',
                gripWrap: 'flex items-center gap-[3px]',
                gripLine: `w-[3px] rounded-full transition-[background-color,height] duration-150 ${verticalGripClass('right')}`
              },
              {
                edge: 'bottom' as const,
                orientation: 'horizontal' as const,
                label: '拖曳调整窗口高度',
                min: MIN_HEIGHT,
                max: MAX_HEIGHT,
                now: customHeight,
                trackPos: 'inset-x-0 top-[calc(100%+8px)] h-5 cursor-ns-resize',
                gripWrap: 'flex flex-col items-center gap-[3px]',
                gripLine: `h-[3px] rounded-full transition-[background-color,width] duration-150 ${horizontalGripClass('bottom')}`
              }
            ] as const
          ).map(bar => (
            <div
              key={bar.edge}
              role="separator"
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- WAI-ARIA Window Splitter: focusable separator with aria-valuenow/min/max
              tabIndex={0}
              aria-orientation={bar.orientation}
              aria-label={bar.label}
              aria-valuemin={bar.min}
              aria-valuemax={bar.max}
              aria-valuenow={bar.now}
              onPointerDown={event => startResize(bar.edge, event)}
              onLostPointerCapture={handleLostPointerCapture}
              onKeyDown={event => handleResizeKeyDown(bar.edge, event)}
              className={`${SITE_FOCUS_RING_CLASS} group absolute ${bar.trackPos} z-20 hidden touch-none items-center justify-center rounded-xl transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass(bar.edge)}`}
            >
              <span className={bar.gripWrap} aria-hidden="true">
                <span className={bar.gripLine} />
                <span className={bar.gripLine} />
              </span>
            </div>
          ))}

          {/* Bottom-left & bottom-right corner resize handles (8px outside both edges) */}
          {(
            [
              {
                edge: 'bottom-left' as const,
                pos: 'right-[calc(100%+8px)] cursor-nesw-resize',
                lines: [
                  [2.5, 2.5, 9.5, 9.5],
                  [2.5, 7, 5, 9.5]
                ]
              },
              {
                edge: 'bottom-right' as const,
                pos: 'left-[calc(100%+8px)] cursor-nwse-resize',
                lines: [
                  [9.5, 2.5, 2.5, 9.5],
                  [9.5, 7, 7, 9.5]
                ]
              }
            ] as const
          ).map(corner => (
            <div
              key={corner.edge}
              role="button"
              tabIndex={0}
              aria-label="拖曳同时调整窗口宽高"
              onPointerDown={event => startResize(corner.edge, event)}
              onLostPointerCapture={handleLostPointerCapture}
              onKeyDown={event => handleResizeKeyDown(corner.edge, event)}
              className={`${SITE_FOCUS_RING_CLASS} group absolute top-[calc(100%+8px)] ${corner.pos} z-30 hidden h-5 w-5 touch-none items-center justify-center rounded-lg transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass(corner.edge)}`}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                aria-hidden="true"
                className={`transition-colors duration-150 ${cornerGripClass(corner.edge)}`}
              >
                {corner.lines.map(([x1, y1, x2, y2], idx) => (
                  <line key={idx} x1={x1} y1={y1} x2={x2} y2={y2} />
                ))}
              </svg>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
