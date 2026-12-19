import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'

import { useSiteLocale } from '@/i18n/locale'
import { useSiteTheme } from '@/utils/theme'

import { buildInterweaveDemoUrl, postInterweaveDemoSettings } from '../-utils/demo-url'

// Match Interweave desktop app's native window minimum constraints (apps/interweave/main.go).
const MIN_WIDTH = 400
const MIN_HEIGHT = 600
const DEFAULT_HEIGHT = 720
const MAX_HEIGHT = 900
const KEYBOARD_RESIZE_STEP = 32

type ResizeEdge = 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right'

interface DragState {
  edge: ResizeEdge
  startX: number
  startY: number
  startWidth: number
  startHeight: number
  maxWidth: number
  pointerId: number
  handleEl: HTMLDivElement
}

const SKELETON_ROWS = [
  { y: 84, titleW: 168, metaW: 248, tags: 2 },
  { y: 154, titleW: 192, metaW: 236, tags: 2 },
  { y: 224, titleW: 148, metaW: 228, tags: 2 },
  { y: 294, titleW: 214, metaW: 256, tags: 2 },
  { y: 364, titleW: 232, metaW: 264, tags: 2 },
  { y: 434, titleW: 246, metaW: 218, tags: 2 },
  { y: 504, titleW: 158, metaW: 224, tags: 2 },
  { y: 574, titleW: 176, metaW: 220, tags: 2 },
  { y: 644, titleW: 162, metaW: 216, tags: 2 }
] as const

function InterweaveWindowSkeleton() {
  return (
    <svg
      viewBox="0 0 1200 720"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full motion-safe:animate-pulse"
      aria-hidden="true"
    >
      {/* Floating macOS sidebar card matching real Interweave Library layout (8px inset, 24px radius) */}
      <rect x="8" y="8" width="236" height="704" rx="24" fill="var(--iw-skeleton-surface)" />
      <rect
        x="8.5"
        y="8.5"
        width="235"
        height="703"
        rx="23.5"
        fill="none"
        stroke="var(--site-border)"
        strokeWidth="1"
      />

      {/* Primary navigation rows: Library (active), Gallery, Graph */}
      <rect x="18" y="54" width="216" height="36" rx="18" fill="var(--iw-skeleton-block-strong)" />
      <circle cx="38" cy="72" r="7" fill="var(--iw-skeleton-block-strong)" />
      <rect x="54" y="66" width="62" height="12" rx="6" fill="var(--iw-skeleton-block-strong)" />

      <circle cx="38" cy="112" r="7" fill="var(--iw-skeleton-block)" />
      <rect x="54" y="106" width="56" height="12" rx="6" fill="var(--iw-skeleton-block)" />

      <circle cx="38" cy="150" r="7" fill="var(--iw-skeleton-block)" />
      <rect x="54" y="144" width="50" height="12" rx="6" fill="var(--iw-skeleton-block)" />

      {/* Sidebar bottom divider, Settings row, and collapse toggle */}
      <line x1="20" y1="612" x2="232" y2="612" stroke="var(--site-border)" strokeWidth="1" />
      <circle cx="38" cy="642" r="7" fill="var(--iw-skeleton-block)" />
      <rect x="54" y="636" width="64" height="12" rx="6" fill="var(--iw-skeleton-block)" />
      <rect x="29" y="672" width="18" height="14" rx="4" fill="var(--iw-skeleton-block)" />

      {/* Main viewport top toolbar: back/forward history pill + right action buttons */}
      <rect x="276" y="16" width="68" height="36" rx="18" fill="var(--iw-skeleton-surface)" />
      <rect
        x="276.5"
        y="16.5"
        width="67"
        height="35"
        rx="17.5"
        fill="none"
        stroke="var(--site-border)"
        strokeWidth="1"
      />

      <circle cx="1002" cy="34" r="18" fill="var(--iw-skeleton-block-strong)" />
      <rect x="1030" y="16" width="64" height="36" rx="18" fill="var(--iw-skeleton-surface)" />
      <rect
        x="1030.5"
        y="16.5"
        width="63"
        height="35"
        rx="17.5"
        fill="none"
        stroke="var(--site-border)"
        strokeWidth="1"
      />
      <circle cx="1120" cy="34" r="18" fill="var(--iw-skeleton-surface)" />
      <circle cx="1120" cy="34" r="17.5" fill="none" stroke="var(--site-border)" strokeWidth="1" />
      <circle cx="1166" cy="34" r="18" fill="var(--iw-skeleton-surface)" />
      <circle cx="1166" cy="34" r="17.5" fill="none" stroke="var(--site-border)" strokeWidth="1" />

      {/* Library resource rows matching thumbnail + title/meta + right-aligned tag pills */}
      {SKELETON_ROWS.map(row => (
        <g key={row.y}>
          <rect x="288" y={row.y} width="42" height="42" rx="11" fill="var(--iw-skeleton-block-strong)" />
          <rect x="346" y={row.y + 4} width={row.titleW} height="13" rx="6.5" fill="var(--iw-skeleton-block-strong)" />
          <rect x="346" y={row.y + 26} width={row.metaW} height="10" rx="5" fill="var(--iw-skeleton-block)" />
          <rect x="1026" y={row.y + 6} width="64" height="11" rx="5.5" fill="var(--iw-skeleton-block)" />
          {row.tags > 1 && (
            <rect x="1102" y={row.y + 6} width="64" height="11" rx="5.5" fill="var(--iw-skeleton-block)" />
          )}
        </g>
      ))}
    </svg>
  )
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
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const [customWidth, setCustomWidth] = useState<number | null>(null)
  const [customHeight, setCustomHeight] = useState<number>(DEFAULT_HEIGHT)
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null)
  const [maxWidth, setMaxWidth] = useState<number>(1280)
  const [activeEdge, setActiveEdge] = useState<ResizeEdge | null>(null)

  const isDragging = activeEdge !== null

  useEffect(() => {
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }, [theme, locale])

  const handleIframeLoad = () => {
    setIframeLoaded(true)
    postInterweaveDemoSettings(iframeRef.current, theme, locale)
  }

  const endResize = useCallback(() => {
    const drag = dragRef.current
    if (drag) {
      try {
        if (drag.handleEl.hasPointerCapture(drag.pointerId)) {
          drag.handleEl.releasePointerCapture(drag.pointerId)
        }
      } catch {
        // Ignore synthetic/detached pointer capture release errors.
      }
      dragRef.current = null
    }
    setActiveEdge(null)
  }, [])

  const startResize = useCallback((edge: ResizeEdge, event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const frameEl = frameRef.current
    const stageEl = stageRef.current
    if (!frameEl || !stageEl) return

    const frameRect = frameEl.getBoundingClientRect()
    const stageWidth = stageEl.getBoundingClientRect().width
    const handleEl = event.currentTarget

    try {
      handleEl.setPointerCapture(event.pointerId)
    } catch {
      // Fall back to window listeners if pointer capture is unavailable (e.g. synthetic events).
    }

    dragRef.current = {
      edge,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: frameRect.width,
      startHeight: frameRect.height,
      maxWidth: stageWidth,
      pointerId: event.pointerId,
      handleEl
    }
    setMeasuredWidth(Math.round(frameRect.width))
    setMaxWidth(Math.round(stageWidth))
    setActiveEdge(edge)
  }, [])

  useEffect(() => {
    if (!isDragging) return

    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return

      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY

      const horizontalSign =
        drag.edge === 'right' || drag.edge === 'bottom-right'
          ? 1
          : drag.edge === 'left' || drag.edge === 'bottom-left'
            ? -1
            : 0
      if (horizontalSign !== 0) {
        const nextWidth = Math.round(
          Math.min(drag.maxWidth, Math.max(MIN_WIDTH, drag.startWidth + horizontalSign * dx * 2))
        )
        setMeasuredWidth(nextWidth)
        setCustomWidth(nextWidth >= drag.maxWidth - 4 ? null : nextWidth)
      }

      if (drag.edge === 'bottom' || drag.edge === 'bottom-left' || drag.edge === 'bottom-right') {
        const nextHeight = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, drag.startHeight + dy)))
        setCustomHeight(nextHeight)
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endResize)
    window.addEventListener('pointercancel', endResize)
    window.addEventListener('blur', endResize)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endResize)
      window.removeEventListener('pointercancel', endResize)
      window.removeEventListener('blur', endResize)
    }
  }, [endResize, isDragging])

  const isResized = customWidth !== null || customHeight !== DEFAULT_HEIGHT

  const resetSize = useCallback(() => {
    setCustomWidth(null)
    setCustomHeight(DEFAULT_HEIGHT)
    setMeasuredWidth(null)
  }, [])

  const handleResizeKeyDown = useCallback(
    (edge: ResizeEdge, event: ReactKeyboardEvent<HTMLDivElement>) => {
      const frameEl = frameRef.current
      const stageEl = stageRef.current
      if (!frameEl || !stageEl) return

      if (event.key === 'Home') {
        event.preventDefault()
        resetSize()
        return
      }

      const stageWidth = Math.round(stageEl.getBoundingClientRect().width)
      const currentWidth = Math.round(frameEl.getBoundingClientRect().width)
      const currentHeight = customHeight

      const supportsWidth = edge !== 'bottom'
      const supportsHeight = edge === 'bottom' || edge === 'bottom-left' || edge === 'bottom-right'

      if (supportsWidth && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault()
        const widenDir = edge === 'left' || edge === 'bottom-left' ? -1 : 1
        const keyDir = event.key === 'ArrowRight' ? 1 : -1
        const delta = widenDir * keyDir * KEYBOARD_RESIZE_STEP
        const nextWidth = Math.round(Math.min(stageWidth, Math.max(MIN_WIDTH, currentWidth + delta)))
        setMaxWidth(stageWidth)
        setMeasuredWidth(nextWidth)
        setCustomWidth(nextWidth >= stageWidth - 4 ? null : nextWidth)
        return
      }

      if (supportsHeight && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault()
        const delta = event.key === 'ArrowDown' ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP
        const nextHeight = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, currentHeight + delta)))
        setCustomHeight(nextHeight)
      }
    },
    [customHeight, resetSize]
  )

  const displayedWidth = customWidth ?? measuredWidth
  const ariaWidthValue = displayedWidth ?? undefined
  const ariaWidthMax = maxWidth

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
    <section id="demo" className="scroll-mt-20 relative z-10 mx-auto max-w-[1280px] px-4 pb-24 sm:px-10 sm:pb-32">
      <div className="mb-5 flex min-h-9 flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--site-ink-secondary)]">直接操作体验，拖曳窗口边缘或底角自由调整宽高。</p>

        <div className="flex flex-wrap items-center gap-2.5">
          {isResized && displayedWidth !== null && (
            <span className="iw-tabular hidden text-sm text-[var(--site-ink-muted)] sm:inline">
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
          className={`iw-demo-frame relative h-[var(--demo-h)] w-[var(--demo-w)] max-w-full rounded-[32px] border border-[var(--site-border-strong)] bg-[var(--site-bg-elevated)] ${
            isDragging ? 'select-none' : 'transition-[width,height] duration-200 ease-out'
          }`}
        >
          {/* Clipped inner viewport matching exact 32px concentric macOS radius */}
          <div className="relative h-full w-full overflow-hidden rounded-[31px]">
            <div
              className="pointer-events-none absolute top-[20px] left-[22px] z-20 flex items-center gap-2"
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

          {/* Left full-column resize bar (8px outside frame edge) */}
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="拖曳调整窗口宽度"
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={ariaWidthMax}
            aria-valuenow={ariaWidthValue}
            onPointerDown={event => startResize('left', event)}
            onLostPointerCapture={endResize}
            onKeyDown={event => handleResizeKeyDown('left', event)}
            className={`site-focus-ring group absolute inset-y-0 right-[calc(100%+8px)] z-20 hidden w-5 touch-none cursor-ew-resize items-center justify-center rounded-xl transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass('left')}`}
          >
            <span className="flex items-center gap-[3px]" aria-hidden="true">
              <span
                className={`w-[3px] rounded-full transition-[background-color,height] duration-150 ${verticalGripClass('left')}`}
              />
              <span
                className={`w-[3px] rounded-full transition-[background-color,height] duration-150 ${verticalGripClass('left')}`}
              />
            </span>
          </div>

          {/* Right full-column resize bar (8px outside frame edge) */}
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="拖曳调整窗口宽度"
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={ariaWidthMax}
            aria-valuenow={ariaWidthValue}
            onPointerDown={event => startResize('right', event)}
            onLostPointerCapture={endResize}
            onKeyDown={event => handleResizeKeyDown('right', event)}
            className={`site-focus-ring group absolute inset-y-0 left-[calc(100%+8px)] z-20 hidden w-5 touch-none cursor-ew-resize items-center justify-center rounded-xl transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass('right')}`}
          >
            <span className="flex items-center gap-[3px]" aria-hidden="true">
              <span
                className={`w-[3px] rounded-full transition-[background-color,height] duration-150 ${verticalGripClass('right')}`}
              />
              <span
                className={`w-[3px] rounded-full transition-[background-color,height] duration-150 ${verticalGripClass('right')}`}
              />
            </span>
          </div>

          {/* Bottom full-row resize bar (8px outside frame edge) */}
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="horizontal"
            aria-label="拖曳调整窗口高度"
            aria-valuemin={MIN_HEIGHT}
            aria-valuemax={MAX_HEIGHT}
            aria-valuenow={customHeight}
            onPointerDown={event => startResize('bottom', event)}
            onLostPointerCapture={endResize}
            onKeyDown={event => handleResizeKeyDown('bottom', event)}
            className={`site-focus-ring group absolute inset-x-0 top-[calc(100%+8px)] z-20 hidden h-5 touch-none cursor-ns-resize items-center justify-center rounded-xl transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass('bottom')}`}
          >
            <span className="flex flex-col items-center gap-[3px]" aria-hidden="true">
              <span
                className={`h-[3px] rounded-full transition-[background-color,width] duration-150 ${horizontalGripClass('bottom')}`}
              />
              <span
                className={`h-[3px] rounded-full transition-[background-color,width] duration-150 ${horizontalGripClass('bottom')}`}
              />
            </span>
          </div>

          {/* Bottom-left & bottom-right corner resize handles (8px outside both edges) */}
          <div
            role="button"
            tabIndex={0}
            aria-label="拖曳同时调整窗口宽高"
            onPointerDown={event => startResize('bottom-left', event)}
            onLostPointerCapture={endResize}
            onKeyDown={event => handleResizeKeyDown('bottom-left', event)}
            className={`site-focus-ring group absolute top-[calc(100%+8px)] right-[calc(100%+8px)] z-30 hidden h-5 w-5 touch-none cursor-nesw-resize items-center justify-center rounded-lg transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass('bottom-left')}`}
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
              className={`transition-colors duration-150 ${cornerGripClass('bottom-left')}`}
            >
              <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
              <line x1="2.5" y1="7" x2="5" y2="9.5" />
            </svg>
          </div>
          <div
            role="button"
            tabIndex={0}
            aria-label="拖曳同时调整窗口宽高"
            onPointerDown={event => startResize('bottom-right', event)}
            onLostPointerCapture={endResize}
            onKeyDown={event => handleResizeKeyDown('bottom-right', event)}
            className={`site-focus-ring group absolute top-[calc(100%+8px)] left-[calc(100%+8px)] z-30 hidden h-5 w-5 touch-none cursor-nwse-resize items-center justify-center rounded-lg transition-[background-color,box-shadow] duration-150 sm:flex ${barTrackClass('bottom-right')}`}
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
              className={`transition-colors duration-150 ${cornerGripClass('bottom-right')}`}
            >
              <line x1="9.5" y1="2.5" x2="2.5" y2="9.5" />
              <line x1="9.5" y1="7" x2="7" y2="9.5" />
            </svg>
          </div>
        </div>
      </div>
    </section>
  )
}
