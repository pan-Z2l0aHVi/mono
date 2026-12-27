import {
  createSectionHashController,
  createSectionTracker,
  decodeHashId,
  encodeHashFragment,
  formatLocationKey,
  resolveActiveSectionId as resolveActiveSectionIdCore,
  type SectionHashController,
  type SectionHashControllerOptions,
  type SectionHashSyncOptions,
  type SectionSnapshot
} from '@greypan/browser-kit/section-hash'

import { DOC_HEADING_SCROLL_MARGIN } from '../../content/nodes'

export {
  createDocScrollBehavior,
  createScrollSpyNavigationGuard,
  createTanStackRouterSectionHashReplace,
  createVueRouterSectionHashReplace,
  escapeCssId,
  isHashOnlyNavigation,
  type DocScrollBehaviorResult,
  type RouteLocationLike,
  type ScrollBehaviorSavedPosition,
  type ScrollSpyNavigationGuard,
  type TanStackRouterLike,
  type VueRouterLike
} from './adapters'

export { decodeHashId, encodeHashFragment, formatLocationKey }

export const DOC_SECTION_HEADING_SELECTOR = '.mdm-markdown .mdm-heading[id]'

export type ActiveSectionHeadingInput = SectionSnapshot

export interface HeadingTrackerOptions {
  /** 限定扫描标题与监听 DOM 变化的容器；省略时默认观察 `document.body ?? document.documentElement`。 */
  getContainer?: () => HTMLElement | null
  /** 标题选择器，默认 `'.mdm-markdown .mdm-heading[id]'`。 */
  headingSelector?: string
}

export interface HeadingTracker {
  syncContainer(): void
  invalidate(): void
  getHeadings(): readonly HTMLElement[]
  findTargetHeading(targetId: string): HTMLElement | null
  measureHeadings(): readonly ActiveSectionHeadingInput[]
  dispose(): void
}

/** 文档站向后兼容薄封装：委托给 `@greypan/browser-kit/section-hash` 的 `createSectionTracker`。 */
export function createHeadingTracker(options: HeadingTrackerOptions = {}): HeadingTracker {
  const tracker = createSectionTracker({
    getContainer: options.getContainer,
    selector: options.headingSelector ?? DOC_SECTION_HEADING_SELECTOR
  })
  return {
    syncContainer: () => tracker.syncContainer(),
    invalidate: () => tracker.invalidate(),
    getHeadings: () => tracker.getSections(),
    findTargetHeading: targetId => tracker.findTargetSection(targetId),
    measureHeadings: () => tracker.measureSections(),
    dispose: () => tracker.dispose()
  }
}

export interface ResolveActiveSectionOptions {
  readonly headings: readonly ActiveSectionHeadingInput[]
  readonly scrollTop: number
  readonly maxScrollTop: number
  readonly activationLine: number
}

export type SyncRouteOptions = SectionHashSyncOptions
export type DocSectionHashController = SectionHashController

export interface DocSectionHashControllerOptions extends Omit<
  SectionHashControllerOptions,
  'selector' | 'shouldReplaceHash' | 'shouldCancelRecoveryOnPointerDown'
> {
  /** 标题选择器，默认 `'.mdm-markdown .mdm-heading[id]'`。 */
  headingSelector?: string
}

function isOverlayScrollbarPointerEvent(event: PointerEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
  for (const node of path) {
    if (node instanceof Element && node.classList.contains('os-scrollbar')) return true
  }
  return false
}

/** 文档站向后兼容封装：接收 `headings` 字段并委托给 `@greypan/browser-kit/section-hash`。 */
export function resolveActiveSectionId({
  headings,
  scrollTop,
  maxScrollTop,
  activationLine
}: ResolveActiveSectionOptions): string | null | undefined {
  return resolveActiveSectionIdCore({
    sections: headings,
    scrollTop,
    maxScrollTop,
    activationLine
  })
}

/**
 * 文档站薄封装控制器：复用 `@greypan/browser-kit/section-hash` 核心引擎，
 * 仅注入文档站默认标题选择器、吸顶偏移量、OverlayScrollbars 滚动条手势识别与 `#section-*` 归属判定。
 */
export function createDocSectionHashController(
  options: DocSectionHashControllerOptions = {}
): DocSectionHashController {
  const { headingSelector, scrollMargin, ...rest } = options
  return createSectionHashController({
    ...rest,
    selector: headingSelector ?? DOC_SECTION_HEADING_SELECTOR,
    scrollMargin: scrollMargin ?? DOC_HEADING_SCROLL_MARGIN,
    shouldReplaceHash: (currentId, _nextId, trackedElements) =>
      currentId.startsWith('section-') || trackedElements.some(el => el.id === currentId),
    shouldCancelRecoveryOnPointerDown: isOverlayScrollbarPointerEvent
  })
}
