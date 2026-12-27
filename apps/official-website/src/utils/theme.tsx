import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { SITE_STORAGE_NAMESPACE, siteStorage } from './storage'

export type SiteTheme = 'dark' | 'light'

export const THEME_STORAGE_KEY = 'theme'
export const THEME_STORAGE_FULL_KEY = `${SITE_STORAGE_NAMESPACE}:${THEME_STORAGE_KEY}`

function readStoredTheme(): SiteTheme | null {
  const stored = siteStorage.get<unknown>(THEME_STORAGE_KEY)
  if (stored === 'dark' || stored === 'light') return stored
  return null
}

function detectSystemTheme(): SiteTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function detectInitialTheme(): SiteTheme {
  return readStoredTheme() ?? detectSystemTheme()
}

interface ThemeContextValue {
  theme: SiteTheme
  setTheme: (next: SiteTheme) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [hasStoredTheme, setHasStoredTheme] = useState<boolean>(() => readStoredTheme() !== null)
  const [theme, setThemeState] = useState<SiteTheme>(detectInitialTheme)

  useEffect(() => {
    document.documentElement.style.colorScheme = theme
  }, [theme])

  useEffect(() => {
    if (hasStoredTheme || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => {
      setThemeState(event.matches ? 'dark' : 'light')
    }
    mediaQuery.addEventListener('change', handleChange)
    return () => {
      mediaQuery.removeEventListener('change', handleChange)
    }
  }, [hasStoredTheme])

  const setTheme = useCallback((next: SiteTheme) => {
    setHasStoredTheme(true)
    setThemeState(next)
    siteStorage.set(THEME_STORAGE_KEY, next)
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [setTheme, theme])

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [setTheme, theme, toggleTheme])

  return (
    <ThemeContext.Provider value={value}>
      <web-ui-theme appearance={theme} resolved-appearance={theme} className="block min-h-screen">
        {children}
      </web-ui-theme>
    </ThemeContext.Provider>
  )
}

export function useSiteTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useSiteTheme must be used inside ThemeProvider')
  return value
}
