import { useEffect, useRef } from 'react'

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Restrained Apple-style hero background parallax.
 * Writes a GPU-only transform + subtle opacity fade directly to the target element
 * via rAF without triggering React re-renders.
 */
export function useHeroParallax<T extends HTMLElement>(factor = 0.22) {
  const ref = useRef<T>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || prefersReducedMotion()) return

    let rafId = 0
    const update = () => {
      rafId = 0
      const y = window.scrollY
      if (y > 900) return
      const shift = Math.min(y * factor, 160)
      const opacity = Math.max(0.2, 1 - y / 760)
      el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`
      el.style.opacity = opacity.toFixed(3)
    }

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update)
      }
    }

    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [factor])

  return ref
}

/**
 * Subtle viewport-centered vertical parallax (±rangePx) for decorative visual layers
 * inside card cards. Strictly transform-only, zero layout thrash, disabled under
 * prefers-reduced-motion.
 */
export function useElementParallax<T extends HTMLElement>(rangePx = 14) {
  const ref = useRef<T>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || prefersReducedMotion()) return

    let rafId = 0
    const update = () => {
      rafId = 0
      const rect = el.getBoundingClientRect()
      const vh = window.innerHeight || 900
      if (rect.bottom < -80 || rect.top > vh + 80) return
      const centerOffset = (rect.top + rect.height / 2 - vh / 2) / (vh / 2)
      const clamped = Math.max(-1, Math.min(1, centerOffset))
      const shift = clamped * rangePx
      el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`
    }

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update)
      }
    }

    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [rangePx])

  return ref
}
