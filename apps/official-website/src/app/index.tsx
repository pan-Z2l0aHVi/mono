import appScrollbarsOptions from '@greypan/app-scrollbars'
import { useOverlayScrollbars } from 'overlayscrollbars-react'
import { StrictMode, useEffect } from 'react'

import { DownloadSection } from '@/components/DownloadSection'
import { FaqSection } from '@/components/FaqSection'
import { FeaturesSection } from '@/components/FeaturesSection'
import { HeroSection } from '@/components/HeroSection'
import { LiveDemoSection } from '@/components/LiveDemoSection'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { LocaleProvider, type SiteLocale } from '@/i18n/locale'
import { ThemeProvider } from '@/utils/theme'

export function OfficialWebsiteContent() {
  const [initPageScrollbars] = useOverlayScrollbars({ options: appScrollbarsOptions })

  useEffect(() => {
    initPageScrollbars(document.body)
  }, [initPageScrollbars])

  return (
    <div className="min-h-screen bg-[var(--site-bg)] text-[var(--site-ink)] transition-colors duration-200">
      <SiteHeader />
      <main>
        <HeroSection />
        <LiveDemoSection />
        <FeaturesSection />
        <DownloadSection />
        <FaqSection />
      </main>
      <SiteFooter />
    </div>
  )
}

export default function App({ initialLocale }: { initialLocale: SiteLocale }) {
  return (
    <StrictMode>
      <LocaleProvider initialLocale={initialLocale}>
        <ThemeProvider>
          <OfficialWebsiteContent />
        </ThemeProvider>
      </LocaleProvider>
    </StrictMode>
  )
}
