import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from 'react'

import { useSiteLocale } from '@/i18n/locale'
import { buildInterweaveDemoUrl, postInterweaveDemoSettings } from '@/utils/demo-url'
import { useSiteTheme } from '@/utils/theme'

// Match Interweave desktop app's native window minimum constraints (apps/interweave/main.go).
const MIN_WIDTH = 400
const MIN_HEIGHT = 600
const DEFAULT_HEIGHT = 720
const MAX_HEIGHT = 900

type ResizeEdge = 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right'

interface DragState {
  edge: ResizeEdge
  startX: number
  startY: number
  startWidth: number
  startHeight: number
  maxWidth: number
}

export function LiveDemoSection() {
  const { theme } = useSiteTheme()
  const { locale } = useSiteLocale()
  const stageRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const dragRef = useRef<DragState | null>(null)

  // Freeze initial src so subsequent theme/language toggles sync live via postMessage without reloading the iframe.
  const [initialSrc] = useState(() => buildInterweaveDemoUrl(theme, locale, { chrome: 'macos' }))
  const [customWidth, setCustomWidth] = useState<number | null>(null)
  const [customHeight, setCustomHeight] = useState<number>(DEFAULT_HEIGHT)
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  // Fullscreen standalone tab omits macOS window chrome inset.
  const fullscreenUrl = buildInterweaveDemoUrl(theme, locale)

  useEffect(() => {
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }, [theme, locale])

  const handleIframeLoad = () => {
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }

  const startResize = useCallback((edge: ResizeEdge, event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const frameEl = frameRef.current
    const stageEl = stageRef.current
    if (!frameEl || !stageEl) return

    const frameRect = frameEl.getBoundingClientRect()
    const stageWidth = stageEl.getBoundingClientRect().width

    dragRef.current = {
      edge,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: frameRect.width,
      startHeight: frameRect.height,
      maxWidth: stageWidth
    }
    setMeasuredWidth(Math.round(frameRect.width))
    setIsDragging(true)
  }, [])

  useEffect(() => {
    if (!isDragging) return

    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return

      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY

      if (drag.edge === 'right' || drag.edge === 'bottom-right') {
        const nextWidth = Math.round(Math.min(drag.maxWidth, Math.max(MIN_WIDTH, drag.startWidth + dx * 2)))
        setMeasuredWidth(nextWidth)
        setCustomWidth(nextWidth >= drag.maxWidth - 4 ? null : nextWidth)
      } else if (drag.edge === 'left' || drag.edge === 'bottom-left') {
        const nextWidth = Math.round(Math.min(drag.maxWidth, Math.max(MIN_WIDTH, drag.startWidth - dx * 2)))
        setMeasuredWidth(nextWidth)
        setCustomWidth(nextWidth >= drag.maxWidth - 4 ? null : nextWidth)
      }

      if (drag.edge === 'bottom' || drag.edge === 'bottom-left' || drag.edge === 'bottom-right') {
        const nextHeight = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, drag.startHeight + dy)))
        setCustomHeight(nextHeight)
      }
    }

    const onPointerUp = () => {
      dragRef.current = null
      setIsDragging(false)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    }
  }, [isDragging])

  const isResized = customWidth !== null || customHeight !== DEFAULT_HEIGHT

  const resetSize = () => {
    setCustomWidth(null)
    setCustomHeight(DEFAULT_HEIGHT)
    setMeasuredWidth(null)
  }

  const displayedWidth = customWidth ?? measuredWidth

  return (
    <section id="demo" className="scroll-mt-20 relative z-10 mx-auto max-w-[1280px] px-4 pb-24 sm:px-8 sm:pb-32">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--site-ink-secondary)]">直接操作体验，拖曳窗口边缘或底角自由调整宽高。</p>

        <div className="flex flex-wrap items-center gap-2.5">
          {isResized && displayedWidth !== null && (
            <span className="site-tabular hidden text-sm text-[var(--site-ink-muted)] sm:inline">
              {`${displayedWidth} × ${customHeight}`}
            </span>
          )}

          {isResized && (
            <button
              type="button"
              onClick={resetSize}
              className="site-focus-ring hidden h-9 items-center rounded-full border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-3.5 text-sm font-medium text-[var(--site-ink-secondary)] transition-[border-color,color] duration-150 hover:border-[var(--site-border-strong)] hover:text-[var(--site-ink)] sm:inline-flex"
            >
              恢复默认
            </button>
          )}

          <a
            href={fullscreenUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="site-focus-ring inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[var(--site-border)] bg-[var(--site-bg-elevated)] px-3.5 text-sm font-medium text-[var(--site-ink)] no-underline transition-[border-color,background-color] duration-150 hover:border-[var(--site-border-strong)]"
          >
            <span>全屏打开</span>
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
      </div>

      {/* Resizable stage container */}
      <div ref={stageRef} className="flex w-full justify-center">
        {/* True macOS hidden-titlebar window frame: 32px outer concentric radius (24px sidebar radius + 8px inset) */}
        <div
          ref={frameRef}
          style={
            {
              '--demo-w': customWidth !== null ? `${customWidth}px` : '100%',
              '--demo-h': `${customHeight}px`
            } as CSSProperties
          }
          className={`site-demo-frame relative h-[var(--demo-h)] w-[var(--demo-w)] max-w-full rounded-[32px] border border-[var(--site-border-strong)] bg-[var(--site-bg-elevated)] ${
            isDragging ? 'select-none' : 'transition-[width,height] duration-200 ease-out'
          }`}
        >
          {/* Clipped inner viewport matching exact 32px concentric macOS radius */}
          <div className="relative h-full w-full overflow-hidden rounded-[31px]">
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
              className={`block h-full w-full border-0 bg-transparent ${isDragging ? 'pointer-events-none' : ''}`}
            />
          </div>

          {/* Left edge resize handle */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖曳调整窗口宽度"
            onPointerDown={event => startResize('left', event)}
            className="group absolute inset-y-10 -left-3 z-20 hidden w-6 touch-none cursor-ew-resize items-center justify-center sm:flex"
          >
            <span
              className={`h-14 w-1 rounded-full transition-[background-color,height] duration-150 ${
                isDragging
                  ? 'h-20 bg-[var(--site-accent)]'
                  : 'bg-[var(--site-border-strong)] opacity-60 group-hover:h-20 group-hover:bg-[var(--site-accent)] group-hover:opacity-100'
              }`}
            />
          </div>

          {/* Right edge resize handle */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖曳调整窗口宽度"
            onPointerDown={event => startResize('right', event)}
            className="group absolute inset-y-10 -right-3 z-20 hidden w-6 touch-none cursor-ew-resize items-center justify-center sm:flex"
          >
            <span
              className={`h-14 w-1 rounded-full transition-[background-color,height] duration-150 ${
                isDragging
                  ? 'h-20 bg-[var(--site-accent)]'
                  : 'bg-[var(--site-border-strong)] opacity-60 group-hover:h-20 group-hover:bg-[var(--site-accent)] group-hover:opacity-100'
              }`}
            />
          </div>

          {/* Bottom edge resize handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="拖曳调整窗口高度"
            onPointerDown={event => startResize('bottom', event)}
            className="group absolute inset-x-12 -bottom-3 z-20 hidden h-6 touch-none cursor-ns-resize items-center justify-center sm:flex"
          >
            <span
              className={`h-1 w-16 rounded-full transition-[background-color,width] duration-150 ${
                isDragging
                  ? 'w-24 bg-[var(--site-accent)]'
                  : 'bg-[var(--site-border-strong)] opacity-60 group-hover:w-24 group-hover:bg-[var(--site-accent)] group-hover:opacity-100'
              }`}
            />
          </div>

          {/* Bottom-left & bottom-right corner resize handles */}
          <div
            aria-label="拖曳同时调整窗口宽高"
            onPointerDown={event => startResize('bottom-left', event)}
            className="absolute -bottom-2.5 -left-2.5 z-30 hidden h-8 w-8 touch-none cursor-nesw-resize sm:block"
          />
          <div
            aria-label="拖曳同时调整窗口宽高"
            onPointerDown={event => startResize('bottom-right', event)}
            className="absolute -right-2.5 -bottom-2.5 z-30 hidden h-8 w-8 touch-none cursor-nwse-resize sm:block"
          />
        </div>
      </div>
    </section>
  )
}
