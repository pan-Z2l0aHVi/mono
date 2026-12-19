import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type SiteTheme = 'dark' | 'light'

const THEME_STORAGE_KEY = 'official-website:theme'
const LEGACY_THEME_STORAGE_KEY = 'interweave-official:theme'

function readStoredTheme(): SiteTheme | null {
  if (typeof window === 'undefined') return null
  try {
    const stored =
      window.localStorage.getItem(THEME_STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY)
    if (stored === 'dark' || stored === 'light') return stored
  } catch {
    // Ignore storage unavailability.
  }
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
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Ignore storage write failures.
    }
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
