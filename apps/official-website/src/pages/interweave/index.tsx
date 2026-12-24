import { createFileRoute } from '@tanstack/react-router'

import { usePageHead } from '@/app/page-head'
import { interweaveAssetUrl } from '@/utils/media'

import { DownloadSection } from './-components/DownloadSection'
import { FaqSection } from './-components/FaqSection'
import { FeaturesSection } from './-components/FeaturesSection'
import { HeroSection } from './-components/HeroSection'
import { LiveDemoSection } from './-components/LiveDemoSection'
import { RoadmapSection } from './-components/RoadmapSection'
import { SiteFooter } from './-components/SiteFooter'
import { SiteHeader } from './-components/SiteHeader'
import { WhyInterweaveSection } from './-components/WhyInterweaveSection'

export function InterweavePage() {
  usePageHead({
    title: 'Interweave · 把散落的文件与灵感织成星图',
    description:
      'Interweave 不是传统文件管理器，而是轻量、离线、隐私优先的私人灵感库。原件留在原地，用扁平标签、画廊、星图与本机 MCP 将本地文件与网页自然相连。',
    icon: interweaveAssetUrl('logo.png')
  })

  return (
    <div data-product="interweave">
      <web-ui-layout no-sidebar header-glow>
        <SiteHeader />
        <HeroSection />
        <LiveDemoSection />
        <WhyInterweaveSection />
        <FeaturesSection />
        <RoadmapSection />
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
