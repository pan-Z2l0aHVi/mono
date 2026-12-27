export { webUiBackTopAriaLabel, webUiLayoutAriaLabels, type ShellLayoutAriaLabels } from './a11y'
export {
  createAppShellState,
  DEFAULT_THEME_ACCENT,
  onAccentFor,
  THEME_ACCENT_PRESETS,
  type AppShellState,
  type AppShellStateSnapshot,
  type CreateAppShellStateOptions,
  type ThemeAccent,
  type ThemeAccentId,
  type ThemeAccentPreset,
  type ThemeAppearance,
  type ThemeMotion
} from './state'
export { findDropdownItemFromEvent, navigateDropdownGridKeydown } from './accent-grid'
export { GITHUB_LABEL, MONO_GITHUB_REPO_URL, openGithubRepo } from './github'
export { contentEndGutter, DOC_CONTENT_CLASS } from './layout'
export {
  createDocScrollBehavior,
  createDocSectionHashController,
  createHeadingTracker,
  createScrollSpyNavigationGuard,
  createTanStackRouterSectionHashReplace,
  createVueRouterSectionHashReplace,
  decodeHashId,
  DOC_SECTION_HEADING_SELECTOR,
  encodeHashFragment,
  escapeCssId,
  formatLocationKey,
  isHashOnlyNavigation,
  resolveActiveSectionId,
  type ActiveSectionHeadingInput,
  type DocScrollBehaviorResult,
  type DocSectionHashController,
  type DocSectionHashControllerOptions,
  type HeadingTracker,
  type HeadingTrackerOptions,
  type ResolveActiveSectionOptions,
  type RouteLocationLike,
  type ScrollBehaviorSavedPosition,
  type ScrollSpyNavigationGuard,
  type SyncRouteOptions,
  type TanStackRouterLike,
  type VueRouterLike
} from './section-hash'
export {
  scrollActiveSidebarLink,
  type OverlayScrollbarsElementsLike,
  type OverlayScrollbarsInstanceLike,
  type ScrollActiveSidebarLinkOptions,
  type SidebarScrollBlock,
  type SidebarScrollContainer
} from './sidebar-scroll'
export {
  createTableScrollBinder,
  MDM_TABLE_GLOW_CLASS,
  MDM_TABLE_GLOW_LEFT_CLASS,
  MDM_TABLE_GLOW_LEFT_CLASSES,
  MDM_TABLE_GLOW_RIGHT_CLASS,
  MDM_TABLE_GLOW_RIGHT_CLASSES,
  MDM_TABLE_SHELL_CLASS,
  syncTableOverflowAttrs
} from './table-scroll'
