function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function isSafeRedirectRoute(route: string | null): route is string {
  if (!route) return false
  return route.startsWith('/') && !route.startsWith('//') && !route.startsWith('/\\') && !hasControlChar(route)
}

export function restoreGithubPagesRedirect(
  baseUrl: string = import.meta.env.BASE_URL,
  win: Pick<Window, 'location' | 'history'> = window
): boolean {
  const redirectedRoute = new URLSearchParams(win.location.search).get('redirect')
  if (!isSafeRedirectRoute(redirectedRoute)) return false
  const basePath = baseUrl.replace(/\/$/, '')
  win.history.replaceState(null, '', `${basePath}${redirectedRoute}`)
  return true
}
