import '@/assets/global.css'
import '@/locales/main.loader.js'

import { createRoot } from 'react-dom/client'

import App from '@/app'
import { detectInitialLocale, loadSiteLocale } from '@/i18n/locale'

const initialLocale = detectInitialLocale()
await loadSiteLocale(initialLocale)

createRoot(document.getElementById('root')!).render(<App initialLocale={initialLocale} />)
