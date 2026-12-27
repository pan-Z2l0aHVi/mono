export {
  createDocScrollBehavior,
  createScrollSpyNavigationGuard,
  createTanStackRouterSectionHashReplace,
  createVueRouterSectionHashReplace,
  isHashOnlyNavigation,
  type DocScrollBehaviorResult,
  type RouteLocationLike,
  type ScrollBehaviorSavedPosition,
  type ScrollSpyNavigationGuard,
  type TanStackRouterLike,
  type VueRouterLike
} from './adapters'
export {
  createDocSectionHashController,
  type DocSectionHashController,
  type DocSectionHashControllerOptions,
  type SyncRouteOptions
} from './controller'
export { createHeadingTracker, type HeadingTracker, type HeadingTrackerOptions } from './headings'
export {
  decodeHashId,
  DOC_SECTION_HEADING_SELECTOR,
  encodeHashFragment,
  escapeCssId,
  formatLocationKey,
  resolveActiveSectionId,
  type ActiveSectionHeadingInput,
  type ResolveActiveSectionOptions
} from './resolve'
