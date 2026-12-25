import { DEFAULT_DURATION_MS, pointerOffset, renderTilt, resetTilt, tiltEnabled } from '@greypan/doc-demo-kit'
import type { WebUiTheme } from '@greypan/web-ui'
import { Link } from '@tanstack/react-router'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useRef } from 'react'

interface QuickLinkCardProps {
  path: string
  label: string
  desc: string
  /** 卡片上半区的可交互活体预览内容。 */
  preview?: ReactNode
  /** 关闭倾斜效果，链接本身仍可点击。 */
  disabled?: boolean
  /** 进入/离开的过渡时长，单位毫秒。 */
  duration?: number
  /** 使用线性缓动；默认走主题的 ease-out 曲线。 */
  linear?: boolean
}

/**
 * 指针事件挂在没有 transform 的外层容器上，它的盒子是稳定的、命中区域不随倾斜变化；
 * 倾斜只作用于内层视觉元素，包围盒不会随倾斜变大、反过来推动倾斜形成抖动。
 *
 * 过渡交给 CSS：进入和离开各占 duration，进入后这段时间内指针的移动也走同一条过渡，
 * 之后改为 0s 直接跟手，既不截断起始动画、也不会持续拖尾。
 */
export default function QuickLinkCard({
  path,
  label,
  desc,
  preview,
  disabled = false,
  duration = DEFAULT_DURATION_MS,
  linear = false
}: QuickLinkCardProps) {
  const visualRef = useRef<HTMLDivElement>(null)
  const baseShadowRef = useRef('')
  const startedAtRef = useRef(0)
  const trackingRef = useRef(false)
  const cleanupTokenRef = useRef(0)

  const easingClass = linear ? 'ease-linear' : 'ease-(--wui-ease-enter)'

  function getVisual() {
    const visual = visualRef.current
    if (!visual) return null
    if (!baseShadowRef.current) {
      baseShadowRef.current = getComputedStyle(visual).getPropertyValue('--wui-glass-shadow').trim()
    }
    return visual
  }

  function handlePointerEnter() {
    // 重新进入时从当前位置接上，第一段移动重新按过渡时长播放。
    startedAtRef.current = 0
    trackingRef.current = false
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse') return
    const visual = getVisual()
    if (!visual) return
    if (!tiltEnabled(disabled, visual.closest<WebUiTheme>('web-ui-theme')?.isReducedMotion())) {
      resetTilt(visual)
      return
    }

    cleanupTokenRef.current += 1
    const now = performance.now()
    if (!startedAtRef.current) startedAtRef.current = now
    if (!trackingRef.current && now - startedAtRef.current >= duration) trackingRef.current = true
    visual.style.transitionDuration = trackingRef.current ? '0s' : duration + 'ms'

    const { x, y } = pointerOffset(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
    renderTilt(visual, x, y, baseShadowRef.current)
  }

  function handlePointerLeave() {
    const visual = getVisual()
    if (!visual || !visual.style.transform) return
    if (!tiltEnabled(disabled, visual.closest<WebUiTheme>('web-ui-theme')?.isReducedMotion())) {
      resetTilt(visual)
      return
    }

    trackingRef.current = false
    visual.style.transitionDuration = duration + 'ms'
    renderTilt(visual, 0, 0, baseShadowRef.current)

    // 归位动画播完后再清掉内联样式，让卡片回到与未 hover 完全相同的状态。
    const token = cleanupTokenRef.current + 1
    cleanupTokenRef.current = token
    window.setTimeout(() => {
      if (cleanupTokenRef.current !== token) return
      resetTilt(visual)
    }, duration)
  }

  return (
    <article
      className="group relative block h-full rounded-3xl text-left"
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div
        ref={visualRef}
        className={[
          'wui-glass isolate flex h-full min-h-60 flex-col justify-between rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none]',
          'transition-[transform,box-shadow]',
          easingClass,
          '[--wui-glass-corner-radius:24px]'
        ].join(' ')}
      >
        {preview ? <div className="flex min-h-32 w-full flex-1 items-center justify-center py-3">{preview}</div> : null}

        <div className="mt-4 border-t border-(--wui-color-border)/45 pt-4">
          <div className="flex items-center justify-between gap-3">
            <Link
              to={path}
              className="rounded-md text-[15px] font-semibold tracking-tight text-(--wui-color-text) transition-colors hover:text-(--wui-color-accent) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-accent)"
            >
              {label}
            </Link>
            <Link
              to={path}
              className="inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-medium text-(--wui-color-accent) transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-accent)"
            >
              查看演示 →
            </Link>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-(--wui-color-text-secondary) line-clamp-2">{desc}</p>
        </div>
      </div>
    </article>
  )
}
