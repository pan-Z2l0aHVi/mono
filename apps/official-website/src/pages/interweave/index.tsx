import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'

import { DownloadSection } from './-components/DownloadSection'
import { FaqSection } from './-components/FaqSection'
import { FeaturesSection } from './-components/FeaturesSection'
import { HeroSection } from './-components/HeroSection'
import { LiveDemoSection } from './-components/LiveDemoSection'
import { SiteFooter } from './-components/SiteFooter'
import { SiteHeader } from './-components/SiteHeader'

export function InterweavePage() {
  const pageTitle = 'Interweave · 本地优先的数字资源星图'

  useEffect(() => {
    document.title = pageTitle
  }, [pageTitle])

  return (
    <>
      <SiteHeader />
      <main>
        <HeroSection />
        <LiveDemoSection />
        <FeaturesSection />
        <DownloadSection />
        <FaqSection />
      </main>
      <SiteFooter />
    </>
  )
}

export const Route = createFileRoute('/interweave/')({
  component: InterweavePage
})
