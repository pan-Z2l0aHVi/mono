import {
  createSectionHashController,
  decodeHashId,
  type SectionHashController
} from '@greypan/browser-kit/section-hash'
import { createFileRoute, useLocation, useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'

import { usePageHead } from '@/app/page-head'
import { interweaveAssetUrl } from '@/utils/media'

import { DownloadSection } from './-components/DownloadSection'
import { FAQ_ITEM_SCROLL_MARGIN, FAQ_SECTION_ID, FaqSection, isFaqAnchorId } from './-components/FaqSection'
import { FeaturesSection } from './-components/FeaturesSection'
import { HeroSection } from './-components/HeroSection'
import { LiveDemoSection } from './-components/LiveDemoSection'
import { RoadmapSection } from './-components/RoadmapSection'
import { SiteFooter } from './-components/SiteFooter'
import { SiteHeader } from './-components/SiteHeader'
import { WhyInterweaveSection } from './-components/WhyInterweaveSection'

const INTERWEAVE_SECTION_SCROLL_MARGIN = 80

function isOverlayScrollbarPointerEvent(event: PointerEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
  for (const node of path) {
    if (node instanceof Element && node.classList.contains('os-scrollbar')) return true
  }
  return false
}

export function InterweavePage() {
  usePageHead({
    title: 'Interweave · 把散落的文件与灵感织成星图',
    description:
      'Interweave 不是传统文件管理器，而是轻量、离线、隐私优先的私人灵感库。原件留在原地，用扁平标签、画廊、星图与本机 MCP 将本地文件与网页自然相连。',
    icon: interweaveAssetUrl('logo.png')
  })

  const router = useRouter()
  const locationHref = useLocation({ select: loc => loc.href })
  const locationHash = useLocation({ select: loc => loc.hash })
  const containerRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<SectionHashController | null>(null)
  const hasMountedRef = useRef(false)

  useEffect(() => {
    const controller = createSectionHashController({
      getContainer: () => containerRef.current,
      selector: 'section[id]:not(#top)',
      scrollMargin: target => {
        if (!target) return INTERWEAVE_SECTION_SCROLL_MARGIN
        if (target.id === 'top') return 0
        return isFaqAnchorId(target.id) ? FAQ_ITEM_SCROLL_MARGIN : INTERWEAVE_SECTION_SCROLL_MARGIN
      },
      shouldReplaceHash: (currentId, nextId, trackedElements) => {
        if (isFaqAnchorId(currentId)) return nextId !== FAQ_SECTION_ID
        return currentId === 'top' || trackedElements.some(el => el.id === currentId)
      },
      shouldCancelRecoveryOnPointerDown: isOverlayScrollbarPointerEvent,
      replaceHash: nextHash =>
        router.navigate({
          to: '.',
          params: true,
          search: true,
          hash: decodeHashId(nextHash) || undefined,
          replace: true,
          resetScroll: false,
          hashScrollIntoView: false
        })
    })
    controllerRef.current = controller
    controller.start()
    return () => {
      controller.stop()
      controllerRef.current = null
    }
  }, [router])

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      return
    }
    controllerRef.current?.syncRoute()
  }, [locationHref])

  return (
    <div ref={containerRef} data-product="interweave">
      <web-ui-layout no-sidebar header-glow>
        <SiteHeader />
        <HeroSection />
        <LiveDemoSection />
        <WhyInterweaveSection />
        <FeaturesSection />
        <RoadmapSection />
        <DownloadSection />
        <FaqSection activeHash={locationHash} />
        <SiteFooter />
      </web-ui-layout>
      <web-ui-back-top></web-ui-back-top>
    </div>
  )
}

export const Route = createFileRoute('/interweave/')({
  component: InterweavePage
})
