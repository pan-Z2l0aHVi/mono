import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'

import { LocaleProvider, type SiteLocale } from '@/i18n/locale'
import { routeTree } from '@/routeTree.gen.ts'
import { ThemeProvider } from '@/utils/theme'

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

// GitHub Pages 子路径 SPA
// 通过其根 404 页面在 `redirect` 中保留了未匹配的 history 路由。
// 在 TanStack Router 读取浏览器位置之前替换。
export function restoreGithubPagesRedirect(
  baseUrl: string = import.meta.env.BASE_URL,
  win: Pick<Window, 'location' | 'history'> = window
): boolean {
  const redirectedRoute = new URLSearchParams(win.location.search).get('redirect')
  if (
    redirectedRoute?.startsWith('/') &&
    !redirectedRoute.startsWith('//') &&
    !redirectedRoute.startsWith('/\\') &&
    !hasControlChar(redirectedRoute)
  ) {
    const basePath = baseUrl.replace(/\/$/, '')
    win.history.replaceState(null, '', `${basePath}${redirectedRoute}`)
    return true
  }
  return false
}

if (import.meta.env.PROD) {
  restoreGithubPagesRedirect()
}

const router = createRouter({
  routeTree,
  basepath: import.meta.env.BASE_URL,
  defaultPreload: 'intent',
  scrollRestoration: true
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

export default function App({ initialLocale }: { initialLocale: SiteLocale }) {
  return (
    <StrictMode>
      <LocaleProvider initialLocale={initialLocale}>
        <ThemeProvider>
          <RouterProvider router={router} />
        </ThemeProvider>
      </LocaleProvider>
    </StrictMode>
  )
}
