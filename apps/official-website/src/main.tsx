import '@/assets/global.css'
import '@/locales/main.loader.js'

import appScrollbarsOptions, { OverlayScrollbars } from '@greypan/app-scrollbars'
import { createRoot } from 'react-dom/client'

import App from '@/app'
import { detectInitialLocale, loadSiteLocale } from '@/i18n/locale'

// 在 React 挂载前同步初始化 document.body 滚动条，避免挂载后再搬移 #root 导致首屏 iframe 中断重载
OverlayScrollbars(document.body, appScrollbarsOptions)

const initialLocale = detectInitialLocale()
await loadSiteLocale(initialLocale)

createRoot(document.getElementById('root')!).render(<App initialLocale={initialLocale} />)
