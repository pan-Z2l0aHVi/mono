import { createFileRoute } from '@tanstack/react-router'

import { usePageHead } from '@/app/page-head'

import { DownloadSection } from './-components/DownloadSection'
import { FaqSection } from './-components/FaqSection'
import { FeaturesSection } from './-components/FeaturesSection'
import { HeroSection } from './-components/HeroSection'
import { LiveDemoSection } from './-components/LiveDemoSection'
import { SiteFooter } from './-components/SiteFooter'
import { SiteHeader } from './-components/SiteHeader'
import { WhyInterweaveSection } from './-components/WhyInterweaveSection'

export function InterweavePage() {
  usePageHead({
    title: 'Interweave · 把散落的文件与灵感织成星图',
    description:
      'Interweave: A lightweight, offline, privacy-first desktop resource library. Not a file manager wrapper—a semantic abstraction layer over your local files and web links with flat tags, a cosmic map, and local MCP support.',
    icon: `${import.meta.env.BASE_URL}interweave/logo.png`
  })

  return (
    <div data-product="interweave">
      <web-ui-layout no-sidebar header-glow>
        <SiteHeader />
        <HeroSection />
        <LiveDemoSection />
        <WhyInterweaveSection />
        <FeaturesSection />
        <DownloadSection />
        <FaqSection />
        <SiteFooter />
      </web-ui-layout>
      <web-ui-back-top></web-ui-back-top>
    </div>
  )
}

export const Route = createFileRoute('/interweave/')({
  component: InterweavePage
})
