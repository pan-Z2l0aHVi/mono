import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { loadLocale } from 'wuchale/load-utils'

export type SiteLocale = 'zh-CN' | 'en'

const LOCALE_STORAGE_KEY = 'official-website:locale'
const LEGACY_LOCALE_STORAGE_KEY = 'interweave-official:locale'

function readStoredLocale(): SiteLocale | null {
  try {
    const raw =
      window.localStorage.getItem(LOCALE_STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_LOCALE_STORAGE_KEY)
    if (raw === 'zh-CN' || raw === 'en') return raw
  } catch {
    // Ignore storage unavailability in private browsing or restricted contexts.
  }
  return null
}

export function detectInitialLocale(): SiteLocale {
  if (typeof window === 'undefined') return 'zh-CN'
  const stored = readStoredLocale()
  if (stored) return stored
  const lang = window.navigator.language || ''
  return lang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

let pendingLoad: Promise<void> = Promise.resolve()

export function loadSiteLocale(locale: SiteLocale): Promise<void> {
  pendingLoad = pendingLoad.then(
    () => loadLocale(locale).then(() => undefined),
    () => loadLocale(locale).then(() => undefined)
  )
  return pendingLoad
}

interface LocaleContextValue {
  locale: SiteLocale
  setLocale: (next: SiteLocale) => void
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

export function LocaleProvider({ initialLocale, children }: { initialLocale: SiteLocale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<SiteLocale>(initialLocale)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const setLocale = useCallback((next: SiteLocale) => {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next)
    } catch {
      // Ignore storage write failures.
    }
    void loadSiteLocale(next).then(() => {
      setLocaleState(next)
    })
  }, [])

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useSiteLocale(): LocaleContextValue {
  const value = useContext(LocaleContext)
  if (!value) throw new Error('useSiteLocale must be used inside LocaleProvider')
  return value
}
