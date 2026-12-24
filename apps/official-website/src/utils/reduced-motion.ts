const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export function isReducedMotionPreferred(target?: Element | null): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
    return true
  }
  const host = target?.closest('web-ui-theme')
  if (host) {
    return host.getAttribute('motion') === 'reduced'
  }
  // Fallback assumes a single page-level <web-ui-theme> host when no target ancestor is available.
  return typeof document !== 'undefined' && document.querySelector('web-ui-theme[motion="reduced"]') !== null
}

export function subscribeReducedMotion(onChange: (reduced: boolean) => void, target?: Element | null): () => void {
  let lastValue = isReducedMotionPreferred(target)
  const notify = () => {
    const nextValue = isReducedMotionPreferred(target)
    if (nextValue === lastValue) return
    lastValue = nextValue
    onChange(nextValue)
  }

  let mql: MediaQueryList | null = null
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mql = window.matchMedia(REDUCED_MOTION_QUERY)
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', notify)
    }
  }

  let observer: MutationObserver | null = null
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
    observer = new MutationObserver(notify)
    observer.observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['motion']
    })
  }

  return () => {
    if (mql && typeof mql.removeEventListener === 'function') {
      mql.removeEventListener('change', notify)
    }
    if (observer) {
      observer.disconnect()
    }
  }
}
