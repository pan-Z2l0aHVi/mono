import { useEffect, useRef } from 'react'

import { isReducedMotionPreferred, subscribeReducedMotion } from '@/utils/reduced-motion'

/**
 * Shared rAF-throttled scroll (and optional resize) listener for GPU-only motion hooks.
 * Automatically disabled under prefers-reduced-motion or web-ui-theme[motion="reduced"].
 */
function useRafScroll<T extends HTMLElement>(
  onFrame: (el: T) => void,
  deps: readonly unknown[],
  options?: { listenResize?: boolean }
) {
  const ref = useRef<T>(null)
  const listenResize = options?.listenResize ?? false

  useEffect(() => {
    const el = ref.current
    if (!el) return

    let rafId = 0
    let active = false

    const update = () => {
      rafId = 0
      onFrame(el)
    }

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update)
      }
    }

    const start = () => {
      if (active) return
      active = true
      update()
      window.addEventListener('scroll', onScroll, { passive: true })
      if (listenResize) {
        window.addEventListener('resize', onScroll, { passive: true })
      }
    }

    const stop = (clearStyles: boolean) => {
      if (active) {
        active = false
        window.removeEventListener('scroll', onScroll)
        if (listenResize) {
          window.removeEventListener('resize', onScroll)
        }
      }
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (clearStyles) {
        el.style.transform = ''
        el.style.opacity = ''
      }
    }

    if (isReducedMotionPreferred(el)) {
      stop(true)
    } else {
      start()
    }

    const unsubscribe = subscribeReducedMotion(reduced => {
      if (reduced) {
        stop(true)
      } else {
        start()
      }
    }, el)

    return () => {
      unsubscribe()
      stop(false)
    }
  }, [listenResize, ...deps])

  return ref
}

/**
 * Restrained Apple-style hero background parallax.
 * Writes a GPU-only transform + subtle opacity fade directly to the target element
 * via rAF without triggering React re-renders.
 */
export function useHeroParallax<T extends HTMLElement>(factor = 0.22) {
  return useRafScroll<T>(
    el => {
      const y = window.scrollY
      if (y > 900) return
      const shift = Math.min(y * factor, 160)
      const opacity = Math.max(0.2, 1 - y / 760)
      el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`
      el.style.opacity = opacity.toFixed(3)
    },
    [factor]
  )
}

/**
 * Subtle viewport-centered vertical parallax (±rangePx) for decorative visual layers
 * inside cards. Strictly transform-only, zero layout thrash, disabled under
 * prefers-reduced-motion.
 */
export function useElementParallax<T extends HTMLElement>(rangePx = 14) {
  return useRafScroll<T>(
    el => {
      const rect = el.getBoundingClientRect()
      const vh = window.innerHeight || 900
      if (rect.bottom < -80 || rect.top > vh + 80) return
      const centerOffset = (rect.top + rect.height / 2 - vh / 2) / (vh / 2)
      const clamped = Math.max(-1, Math.min(1, centerOffset))
      const shift = clamped * rangePx
      el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`
    },
    [rangePx],
    { listenResize: true }
  )
}
