import { createFileRoute } from '@tanstack/react-router'

import { usePageHead } from '@/app/page-head'

import { DownloadSection } from './-components/DownloadSection'
import { FaqSection } from './-components/FaqSection'
import { FeaturesSection } from './-components/FeaturesSection'
import { HeroSection } from './-components/HeroSection'
import { LiveDemoSection } from './-components/LiveDemoSection'
import { SiteFooter } from './-components/SiteFooter'
import { SiteHeader } from './-components/SiteHeader'

export function InterweavePage() {
  usePageHead({
    title: 'Interweave · 本地优先的数字资源星图',
    description:
      'Interweave: Local-first desktop resource library that weaves files and web links into a cosmic map without taking over your files.',
    icon: `${import.meta.env.BASE_URL}interweave/logo.png`
  })

  return (
    <div data-product="interweave">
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

export const Route = createFileRoute('/interweave/')({
  component: InterweavePage
})
