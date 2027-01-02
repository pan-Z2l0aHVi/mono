# @greypan/web-ui

## 19.2.0

### Minor Changes

- 092e1bd: - `web-ui-badge`: expose `--wui-badge-font-size` (default `var(--wui-font-size-caption, 12px)`) and `--wui-badge-font-scale` (default `0.85`) CSS custom properties for numeric badge typography without affecting dot mode, and tighten default `--wui-badge-size` from `18px` to `16px`
- 3d96a60: Remove `background-color` and `color` transitions on `.token-remove` and `.token-overflow` in shared token-selection styles so hover and active states switch instantaneously.

### Patch Changes

- 91c964c: Optimize `web-ui-middle-ellipsis` text measurement hot path with batched microtask reads and offscreen Canvas 2D measurement (falling back to DOM Range when needed), and short-circuit `HeaderGlowScrollController` deep-scroll updates to avoid repeated `getBoundingClientRect()` calls during steady-state scrolling.
- 620753c: Prevent hovering or pressing inner token controls (`+N` overflow pill, token pills/remove buttons, and clear button) in `web-ui-multi-select` and `web-ui-combobox` from darkening or highlighting the outer control container.
- Updated dependencies [620753c]
  - @greypan/icons@0.3.0

## 19.1.0

### Minor Changes

- b83ab6c: Keep image preview placeholders and full images in the same render box when `width` and `height` are omitted. Entries with a `placeholder` but no intrinsic dimensions now fit both the placeholder and the full image to the stage with `contain`, so the preview no longer jumps in size when the full image finishes loading; pan bounds, backdrop close, and double-click zoom continue to follow the visible image content instead of the letterbox area.
- 4469da5: Keep the `web-ui-button-group` glass track backdrop brightness constant at the calibrated glass hover tier so hovering or pressing a member button only darkens that member's own state layer instead of dimming the entire group track, including in WebKit.
- b37dac1: Show a centered `variant="box"` spinner in `web-ui-image-preview` while full images with a `placeholder` are still loading (with optional `ariaLabels.loading` override), and enable `user-select: text` on multi-select `.token-label` text in `web-ui-combobox` and `web-ui-multi-select` without triggering accidental dropdown opens or overflow popover dismissal.
- fae3272: Apply progressive-enhancement CSS `text-wrap: balance` to centered short copy and prop-rendered overlay headings (`web-ui-empty` title and description, `web-ui-spinner` box and imperative overlay descriptions, `web-ui-dialog` `.wui-dialog-heading`, and `web-ui-drawer` `.wui-drawer-heading`) to reduce orphan words on wrapped lines without changing public APIs.

### Patch Changes

- 20f5f8c: Render `image-preview` full image at full opacity directly over its placeholder for progressive top-to-bottom streaming decode (while retaining the centered `box` spinner until load/error), and prevent hovering/selecting multi-select token labels from dimming or highlighting the control.
- 87cbdcb: Suppress stale focus rings when pointer-opened overlays (`web-ui-dialog`, `web-ui-drawer`, `web-ui-image-preview`, `web-ui-context-menu`, `web-ui-dropdown`, and `web-ui-popover`) close and return focus after exceeding the 1000ms pointer window, and add Light DOM `[data-wui-pointer-focus]:focus-visible` suppression in `@greypan/web-ui/classes.css` while preserving keyboard focus rings and `@media (forced-colors: active)` outlines.
- 75a75e0: Switch `pointer-focus` `onKeyDown` keyboard-modality detection from a key whitelist to an exclusion list (ignoring pure modifier/lock keys, `Escape`, `Ctrl`/`Meta`/`Alt` shortcuts, and media keys while preserving `Shift+F10` and normal character/edit/function keys).

## 19.0.0

### Major Changes

- ae1eb63: Remove the `./icons` subpath export, `iconGallery` export, and bundled icon generator from `@greypan/web-ui`. Components now consume icons from the standalone `@greypan/icons` package (`dependencies`), `webUiCodeSplittingGroups()` matches `@greypan/icons/dist/generated/*`, and the icon gallery demo section is retired.
- 7510f77: Replace the single checkbox/radio group gap tokens with symmetric direction-specific tokens, add a shared selection-control gap token, and improve button accessibility and truncation.
  
  - Replace `--wui-checkbox-group-gap` with `--wui-checkbox-group-vertical-gap` (default `var(--wui-space-2)`, `8px`) and add `--wui-checkbox-group-horizontal-gap` (default `var(--wui-space-4)`, `16px`).
  - Replace `--wui-radio-group-gap` with `--wui-radio-group-vertical-gap` (default `var(--wui-space-2)`, `8px`) and add `--wui-radio-group-horizontal-gap` (default `var(--wui-space-4)`, `16px`).
  - The old `--wui-checkbox-group-gap` and `--wui-radio-group-gap` tokens are removed.
  - Add `--wui-selection-control-gap` (default `var(--wui-space-2)`, `8px`) shared by checkbox and radio, tightening the indicator-to-label gap from `10px` to `8px`.
  - All five tokens remain overridable on the control/group element or an ancestor inside `<web-ui-theme>`.
  - `web-ui-button`: delegate `aria-pressed` to the internal native button, and truncate the label with an ellipsis when the host width is constrained while keeping prefix and suffix icons visible.

### Minor Changes

- b2276d6: Restore hover and active background feedback on `web-ui-button` when `aria-expanded="true"`: the attribute now conveys expansion semantics only and no longer pins the resting background to `--wui-button-bg-active` or suppresses the hover/active state.
- 89124a7: Support optional `placeholder`, `width`, and `height` fields on `ImagePreviewItem` so thumbnails can display immediately while the full image loads and fade away after it finishes.
- 729bd4d: - `web-ui-button`: apply active background and active glass brightness when `aria-expanded="true"` (non-disabled), matching `web-ui-select[open]`.
  - `web-ui-segmented`: expose `--wui-segmented-trigger-flex` (default `1 1 0%`) so `full` callers can opt into content-proportional trigger widths.
- b9d2005: Update `web-ui-popover` narrow-viewport `max-width` from `min(90vw, 400px)` to `min(calc(100vw - 24px), 400px)` so small screens keep a fixed 12px horizontal margin on each side instead of losing extra width proportionally.
- 4c453b3: Keep the `web-ui-segmented` inset track backdrop brightness constant at the calibrated glass hover tier so hovering an unselected trigger shows its own state layer without dimming the entire track, including in WebKit.
- 89124a7: Stop truncating `toast` headings and messages (use `overflow-wrap: anywhere` for natural wrapping), align icons to the top while keeping action buttons vertically centered with matching left padding, and pin timestamps to the top-right of the body column.
- cea37db: Add `material-symbols:extension-outline-sharp` icon export (`materialSymbolsExtensionOutlineSharp`).
- dbb5ae3: Contain wheel scrolling within open dropdown and select menus and add an optional `takeFocus` flag to `WebUiDropdown.show()`.
- 6a6d7ab: - `web-ui-segmented`: add `full` boolean property to stretch to container width with equal-width `<web-ui-segmented-trigger>` items
  - `web-ui-badge`: expose `--wui-badge-bg` CSS custom property for custom badge/dot background colors
  - `web-ui-popover`: resolve interactive descendant trigger when `slot="trigger"` is a wrapper element (such as `<web-ui-badge>`) and reliably restore focus to inner shadow buttons on Escape
- a12b702: Add a `variant` property (`'icon' | 'box'`, defaulting to `'icon'`) and matching `WebUiSpinner.show({ variant })` option to `web-ui-spinner` (`SPINNER_VARIANTS` / `SpinnerVariant`). `variant="box"` renders an iOS HUD-style translucent dark rounded backdrop with centered light foreground and vertical description layout so spinners remain legible over images and busy surfaces, customizable via `--wui-spinner-box-bg` and `--wui-spinner-box-color`.
- 4d5ce8d: Add an optional `onClose` callback to `toast` options that fires once when a toast finishes closing, including the close reason (`auto`, `manual`, `programmatic`, or `clear`).

### Patch Changes

- 9200526: Improve npm package metadata (`description`, `keywords`) and README badges and related-package links for better discoverability.
- 77c764e: Scale back the state backdrop-filter brightness of `.wui-glass` surfaces on hover/active so WebKit's unclamped background brightening no longer washes out the state tint on white pages. Covers standalone and grouped glass buttons, selection controls (checkbox/radio), field controls and their inner clear/step/token buttons (input, textarea, input-number, select, multi-select, combobox), segmented tracks, and the image-preview toolbar. High-opacity overlay panels keep the base brightening because their measured WebKit deviation is below the perceptible threshold.
- 8674ec5: Fix three edge-case bugs in `web-ui-multi-select` and shared token selection:
  
  - Scroll the active option into view during keyboard navigation and keyboard-triggered overlay open in `web-ui-multi-select`.
  - Enforce the `max-tags` upper bound (clamping negative values to `0`) in `resolveEffectiveVisibleCount` even when a previous layout measurement is cached.
  - Align `web-ui-multi-select` portal dynamic node migration with initial content migration by migrating all child elements (`Array.from(this.children)`).
- b70cf37: Make custom element registration idempotent via an internal `@customElement` decorator so re-importing the library under a shared host runtime logs a version-conflict warning instead of throwing `NotSupportedError`.
- b3e55fa: Refactor glass hover/active state synchronization for `button-group` and `segmented` into a shared internal module without changing public API, behavior, or visuals.
- 780bed3: Smoothly transition the `<web-ui-segmented>` indicator width around its center in pure CSS when dragging across unequal-width triggers, avoiding abrupt width jumps while keeping pointer tracking lag-free.
- 1ebf19d: Support `--wui-button-focus-ring-offset` on `web-ui-button` and set it to `0px` inside `web-ui-button-group` so focus rings stay inside the inter-button gap without overlapping neighbors.
- b736222: Inherit `flex-wrap` inside `web-ui-checkbox-group` Shadow DOM so horizontal checkbox groups wrap cleanly instead of clipping horizontally.
- 08e8436: Switch internal `@greypan/icons` imports to per-set subpath imports (`@greypan/icons/<set>`) and update `webUiCodeSplittingGroups` and `webUiOptimizeDeps` accordingly.
- 555ff6d: Inline the two built-in icons used by `web-ui-layout` (`iconmind:sidebar-outline-regular`) and `web-ui-empty` (`andrsrxn:inbox`) as module-private `IconifyIcon` constants (MIT licensed) and remove `@greypan/web-ui > @greypan/icons/iconmind` and `@greypan/web-ui > @greypan/icons/andrsrxn` from `webUiOptimizeDeps`. Public API is unchanged. Update icon docs and READMEs to recommend per-set imports and `@greypan/icons/vite`.
- e3c86fe: Guard `import.meta.env.DEV` checks and imperative `toast` creation (`createToast`) against DOM-less Node.js / SSR environments so importing the root entry, component subpaths, icons, and Vite entry or invoking `toast` during SSR no longer throws.
- 4419053: Add top-level `types` field and generate and publish `custom-elements.json` (Custom Elements Manifest) during build.
- fe8800f: Upgrade `@floating-ui/dom` to `^1.8.1` and register side-effect-only Lit `ReactiveController` instances in component constructors for `oxlint@1.99.0` compatibility.
- Updated dependencies [a07d4de]
- Updated dependencies [9cfffed]
- Updated dependencies [6072960]
- Updated dependencies [e5b6239]
- Updated dependencies [e3c86fe]
- Updated dependencies [9200526]
- Updated dependencies [9200526]
- Updated dependencies [1ebf19d]
- Updated dependencies [d9af25b]
- Updated dependencies [a6fc6dc]
- Updated dependencies [08e8436]
- Updated dependencies [7510f77]
- Updated dependencies [cbf053a]
- Updated dependencies [555ff6d]
- Updated dependencies [a07d4de]
- Updated dependencies [9cfffed]
- Updated dependencies [4419053]
- Updated dependencies [4419053]
- Updated dependencies [4419053]
- Updated dependencies [fb835bf]
  - @greypan/browser-kit@5.0.0
  - @greypan/js-kit@6.0.0
  - @greypan/icons@0.2.0

## 18.0.0

### Major Changes

- b70bd56: Remove the non-component `bindExpandingField` helper (both the root export and the `@greypan/web-ui/expanding-field` subpath) and the `navigatePopoverLinks` helper export from `@greypan/web-ui/components/popover`.

### Patch Changes

- 7d93f9b: Add the `pepicons-pop:hash-circle` generated icon export (`pepiconsPopHashCircle`).
- Updated dependencies [b70bd56]
- Updated dependencies [b70bd56]
  - @greypan/browser-kit@4.2.0
  - @greypan/js-kit@5.2.0

## 17.3.0

### Minor Changes

- 1a422be: Add native `action` button support (`ToastAction`) and focus-within auto-close pause to `web-ui-toast` and the imperative `toast()` API.

### Patch Changes

- ef0ae55: Consume stale pending user open-change state in `web-ui-collapse` when a controlled `open` update reverts within the same update cycle, preventing rapid accordion clicks from leaking duplicate `open-change` events or desyncing open state.
- 10042b7: Fix accessibility defects across `web-ui-popover`, `web-ui-avatar`, and `web-ui-middle-ellipsis`:
  
  - `web-ui-popover`: add `aria-label` and `aria-labelledby` (taking precedence over `aria-label`, with cross-shadow IDREF resolution and built-in localized fallback) for the dialog panel, sync dynamic updates in portal mode, and stop writing dangling cross-shadow `aria-controls` on the light DOM trigger.
  - `web-ui-avatar`: set `alt=""` on the inner `<img>` because the outer `.avatar-inner` wrapper already exposes `role="img"` and `aria-label`.
  - `web-ui-middle-ellipsis`: mark the off-screen `.measure` helper span `aria-hidden="true"`.
- 7ba0db2: Export `lucide:hash` (`lucideHash`) icon from `@greypan/web-ui/icons`.
- e609839: Align toast action button spacing evenly (`8px` top/right/bottom) by removing extra right padding when a close button is present, and increase `.toast-action-btn` horizontal padding to `12px`.

## 17.2.0

### Minor Changes

- 576311c: Improve mobile and iOS Safari compatibility across interactive components and overlays:
  
  - Add `--wui-safe-area-top`, `--wui-safe-area-bottom`, `--wui-safe-area-left`, and `--wui-safe-area-right` theme tokens (defaulting to `env(safe-area-inset-*, 0px)`) with a `0px` override escape hatch, applied to `drawer` (non-headless), `image-preview`, `dialog`, `toast`, `back-top` (window mode), `context-menu`, and viewport-clamped dropdowns/selects.
  - Remove default iOS tap highlight and long-press callouts on interactive controls, normalize `touch-action: manipulation` on tap targets, gate hover-only styles with `@media (hover: hover) and (pointer: fine)`, and expand coarse-pointer hit areas on small controls.
  - Prevent iOS focus auto-zoom on `input`, `input-number`, `textarea`, `select`, `multi-select`, `combobox`, `autocomplete`, and `editable-text` under `@media (pointer: coarse)`, add `inputmode="decimal"` to `input-number`, and add IME composition guards (`isComposing` / `keyCode === 229`) in `autocomplete`, `editable-text`, and `select`.
  - Improve touch and mobile viewport interactions: touch outside-tap dismissal on `popover` and `dropdown`, ignoring touch hover-pause on `toast`, scroll-cancels-long-press and CSS-resolved safe-area probe in `context-menu`, single-finger touch double-tap zoom and local iOS `gesture*` interception in `image-preview`, and `visualViewport`-aware overlay repositioning and available-height clamping (`100dvh` + `--wui-internal-overlay-available-height`).

### Patch Changes

- 9ad6f4d: Add an initial-only `web-ui-components` group (priority `15`, `minShareCount: 2`, `includeDependenciesRecursively: false`) to `webUiCodeSplittingGroups()` in `@greypan/web-ui/vite` to consolidate shared component chunks in Vite 8+ (Rolldown) builds without pulling lazy route modules into the initial bundle, and migrate README image URLs to `cdn.greypan.com`.
- c60999e: Fix modal dialog and drawer portal detection for nested shadow overlays such as token `+N` popovers, remove non-link `cursor: pointer` on token controls while preserving `not-allowed` in disabled states, prevent token label descender clipping, and collapse older selected tokens into a left-side `+N` badge so newly selected tokens remain visible adjacent to the input.

## 17.1.1

### Patch Changes

- ff7a0cc: Delegate host `tabindex` attribute to the internal native `<button>` in `<web-ui-button>`.
- 1198c8c: Stop dropdown root and submenu overlay positioning updates when closing begins so panels stay anchored during exit transitions instead of jumping when the trigger shifts or hides.
- 8c88ca6: Move coarse-pointer `--wui-control-size: 40px` into `@greypan/web-ui` theme, align `image-preview` and `layout` with `--wui-control-size`, and fix `web-ui-combobox` Lit `change-in-update` warning on initial mount.
- 3005aad: Add the `uixHashtagPlus`, `uixHashtagSearch`, and `uixSharpTrendingHashtag` icon exports backed by `@iconify-json/uix` and `@iconify-json/uix-sharp`.
- 1f03fac: Unify focus rings for `web-ui-multi-select` and `web-ui-combobox`, allow `+N` overflow popover while dropdown is open with dual-overlay harmony, improve keyboard and mobile touch interactions, and align Chinese demo H1 headings.

## 17.1.0

### Minor Changes

- 4596b43: Add `<web-ui-multi-select>` and `<web-ui-combobox>` multi-select token components with single-line `+N` overflow popovers, keyboard token navigation and two-step Backspace deletion, ARIA 1.2 live announcements, customizable `--wui-token-*` CSS custom properties, and exported `TokenSelectionAriaLabelKey` / `TokenSelectionAriaLabels` types. Also set accent `caret-color` by default with customizable `--wui-color-caret` CSS token across `input`, `autocomplete`, `textarea`, `combobox`, and `editable-text`.

### Patch Changes

- 955736c: Complete chrome `user-select: none` / `-webkit-touch-callout: none` rules on `back-top`, `button-group`, `input-number` steppers, `progress`, `progress-circle`, `spinner`, and `checkbox`/`radio`, and explicitly preserve `user-select: text` on `input` and `input-number` fields inside `.wui-no-select` containers.
- a882436: Export `cooliconsHash` (`coolicons:hash`) icon from `@greypan/web-ui/icons`.
- 8ad9abf: Set accent `caret-color` by default with customizable `--wui-color-caret` CSS token on `<web-ui-input-number>`.

## 17.0.0

### Major Changes

- b0142f4: Make `header-glow` on `<web-ui-layout>` transparent at rest (`opacity: 0`) by default and fade in smoothly as content scrolls underneath `<header>` (over the first `16px` of overlap), preventing top-row content washout while staying reactive to dynamic `slot="banner"` and header height changes.
  
  Migration: if you rely on `header-glow` staying visible at rest at the top of the page, set `--wui-glow-opacity: 1` on `<web-ui-layout>` or an ancestor.
- c7fd174: Polish component visual craft and defaults:
  
  - Apply `.wui-glass` styling to unchecked `<web-ui-checkbox>` and `<web-ui-radio>` indicators while keeping checked states solid accent.
  - Add `show-timestamp` / `showTimestamp` option on `<web-ui-toast>` and `toast()` (hidden by default) and reduce the close button size to `20px`.
  - Add inline spacing between `<web-ui-spinner>` and its description text.
  - Increase default `--wui-popover-padding` to `12px 16px`.
  - Add deterministic soft pastel tints and refined typography to `<web-ui-avatar>` initials fallbacks with WCAG AA contrast across light and dark appearances.
  - Introduce `--wui-input-number-width` (`160px`) for `<web-ui-input-number>` instead of sharing `--wui-input-width` (`200px`).
  
  Migration: Replace `--wui-input-width` overrides targeting `<web-ui-input-number>` with `--wui-input-number-width`.

### Minor Changes

- a86bd3a: feat(glow): add `--wui-glow-opacity` CSS custom property to control `.wui-glow` opacity
- 3d1c70a: Replace the native `<textarea>` resize grip in `web-ui-textarea` with a custom bottom-right `pajamas:resize` handle driven by Pointer Events, anchored to the container corner regardless of `suffix`/`clearable`, rendered in a lighter color across states, and usable in `disabled` and `readonly` modes. Add the `no-resizable` boolean property to hide the handle and disable manual vertical resizing, and scope `max-height` to `autosize` mode while clamping manual shrinking to the current `rows` natural height.
- 61217be: Polish visual details across Badge, ButtonGroup, Checkbox, Empty, ImagePreview, and ProgressCircle:
  
  - **ImagePreview**: Switch the full-viewport backdrop to a theme-following translucent surface with frosted blur (`--wui-image-preview-backdrop-blur`, default `18px`), align the counter height with the close button, and add a subtle vertical divider before the zoom reset control in the toolbar.
  - **Badge**: Replace the 1px border with a 2px `box-shadow` cutout ring and tuck default corner offsets inward for count and dot badges.
  - **ButtonGroup**: Shorten the default divider length (`--wui-button-group-divider-length`) from `20px` to `14px`.
  - **Checkbox**: Enlarge the default check icon canvas by `2px` (`--wui-selection-control-size + 2px`) while keeping the checkmark centered and stroke-drawing animation intact.
  - **Empty**: Increase the default icon size (`--wui-empty-icon-size`) from `40px` to `48px`.
  - **ProgressCircle**: Refine the `pie` variant to an outer thin ring with an inset filled sector and clear breathing gap.
- 511d2a9: Improve accessibility and forced-colors support across `web-ui-checkbox-group`, `web-ui-image-preview`, `web-ui-layout`, `web-ui-switch`, and `web-ui-slider`:
  
  - Sync `role="group"` and `aria-disabled` on `<web-ui-checkbox-group>` (including form-associated disabled state) and add reflected `aria-label` and `aria-labelledby` attributes.
  - Add `imagePreview` to `ImagePreviewAriaLabels` for the modal dialog accessible name and trap Tab focus within the open `imagePreview()` dialog.
  - Add `@media (forced-colors: active)` keyboard focus indicators using system `Highlight` outlines for `<web-ui-layout>` sidebar resize handles, `<web-ui-switch>`, and `<web-ui-slider>`.
- e88dc91: Restore the translucent glass surface on unselected checkbox and radio indicators, and support `--wui-button-cursor` on button elements.
- bcf0006: Add the `--wui-progress-circle-font-size` CSS custom property for `<web-ui-progress-circle>` value and default slot typography, and increase the default ring stroke width from `8` to `12`.
- e32bf46: feat(web-ui): add `<web-ui-progress-circle>` component supporting `ring` and `pie` variants and extract shared internal progress controller

### Patch Changes

- dcd1f8e: Suppress pointer-triggered focus rings across nested Shadow DOM boundaries when opening modal `dialog` and `drawer` components via pointer input, while preserving `:focus-visible` indicators for keyboard open and navigation.
- 200661b: Refine dark mode text tokens (`#dcdce0` / `#98989f`), align `segmented` `inset` track glass surface, and adjust `image-preview` toolbar button variants.
- 67445ec: Export `lucideGalleryHorizontalEnd` (`lucide:gallery-horizontal-end`) and `lucidePalette` (`lucide:palette`) icons from `@greypan/web-ui/icons`.
- f87abec: Disable JavaScript and declaration sourcemaps during CI publish builds to reduce published package size and avoid dangling source map references.
- eeed6c6: Refine dark mode surface elevation tokens across page, sidebar, overlay, card, and menu layers, align `segmented` `inset` track fill with `--wui-color-surface-glass`, preserve `--wui-color-surface-control` contrast on unchecked `checkbox` and `radio` indicators without double-dimming disabled labels, and remove redundant glass ring borders on `toast`.
- af1ab02: Add the `octiconMarkGithub24` icon export and restructure component documentation to put interactive samples first with caller-facing FAQ sections.
- b7db111: Add a readable contrast backing for centered values in pie `web-ui-progress-circle` (including `forced-colors` mode) and refresh the built-in `aria-label` when document language changes at runtime.
- Updated dependencies [f87abec]
- Updated dependencies [f87abec]
  - @greypan/browser-kit@4.1.1
  - @greypan/js-kit@5.1.1

## 16.6.0

### Minor Changes

- aaa0ae8: Add desktop `sidebar-overlay` support to `web-ui-layout` so the sidebar can float over full-bleed content with automatic `header` / `footer` offset and a read-only `--wui-layout-sidebar-inset` CSS custom property, and add `lucideSunMoon` (`lucide:sun-moon`) and `lucideGraphStar` (`lucide:graph-star`) icon exports.
- a670267: Export `./package.json` subpath, declare semver `lit` peer dependency (`^3.0.0`), switch internal dependencies to caret ranges (`workspace:^`), drop `./src/**` entries from `sideEffects`, include the MIT `LICENSE` file in published tarballs, and document utility classes, `./icons`, `./expanding-field`, and `iOS >= 16.4` support in READMEs.

### Patch Changes

- d7a2a9d: Add built-in `lucideThumbsUp` (`lucide:thumbs-up`) icon export.
- 42e2af0: Fix a horizontal band seam on rounded `<web-ui-collapse peek>` overlays in macOS Chromium by keeping `.wui-collapse-inner` at `overflow: visible` in peek mode so `.wui-collapse-mask` handles clipping without breaking `backdrop-filter` `mask-image` compositing.
- 42e2af0: Allow `web-ui-dropdown`'s internal trigger wrapper to stretch to the host width when the host is sized or expanded inside flex or grid layouts.
- Updated dependencies [a670267]
- Updated dependencies [a670267]
  - @greypan/browser-kit@4.1.0
  - @greypan/js-kit@5.1.0

## 16.5.0

### Minor Changes

- b12ea6b: Add `no-escape-close` to `<web-ui-drawer>`. When set, Escape and the native `cancel` request no longer close the drawer, and the key press still stays with the drawer instead of reaching overlays underneath. Backdrop clicks, the close button, and drag-to-close keep working. Turning the attribute off at runtime brings Escape closing back right away.

### Patch Changes

- f19aa91: Fix `web-ui-collapse` peek expansion freezing and teleporting by measuring `.wui-collapse-mask` scroll dimensions instead of the clamped inner container, skip no-op peek transitions when content fits within `peek`, inherit host `border-radius` down to internal clip/glow layers so collapsed peek corners do not bleed square edges, raise `.wui-glass::before` to `z-index: 1` so inner `backdrop-filter` layers do not blur the outer glass ring, and expose `data-wui-transitioning` on the host while a collapse transition is running.
- 4ec6b6c: Skip no-op peek collapse transitions when content is shorter than `peek` so `web-ui-collapse` settles immediately without toggling `data-wui-transitioning`.
- d0554cf: Move dual-stage progressive blur feathering into the shared `.wui-glow` utility class across radial and all four directional modifiers, and reuse it directly in `web-ui-layout` and `web-ui-collapse` without extra DOM or custom mask overrides.
- 46a7ce7: Tune light-mode sidebar, secondary, and state-layer surface tokens while preserving dark-mode hover/active weights, add semantic `--wui-color-surface-secondary-hover/active` tokens, and forward `--wui-overlay-min-width` to menu portals.
  
  - Use `display: inline-flex` on `<web-ui-dropdown>` host and `.dropdown-trigger` so trigger buttons align vertically with sibling controls.
- a5b073c: Add `WebUiCSSProperties` to `@greypan/web-ui/types/react` so `--wui-*` CSS custom properties are accepted on custom element `style` props while preserving standard `React.CSSProperties` assignability, and standardize internal browser timer handles in `web-ui-segmented` and `web-ui-spinner` to `window.setTimeout` / `window.clearTimeout` with `number` IDs.
- 462baa5: Fix menu-session `pendingEnsureVisible` reset, reactive updates for dropdown/slider setters, textarea autosize remount and `aria-labelledby`/`data-form-disabled` handling, and image-preview modal close settlement.
- 52c3b69: Consolidate shared internal modules to remove duplication: move `clusterEnds` to `shared/text`, merge overlay property helpers into `shared/overlay/overlay-props`, introduce a box-partitioned shared `ResizeObserver` pool and migrate six size observers, clean up `toast` modal-layer lifecycle tracking, split `layout` sidebar resizing into a sibling module, and extract `getLayoutScale` and `isPointInRect` into `shared/gesture/physics`.
- Updated dependencies [e057c53]
  - @greypan/js-kit@5.0.0
  - @greypan/browser-kit@4.0.1

## 16.4.1

### Patch Changes

- bfb12c0: Restore the `wui-glow` solid gradient layer on collapse overlays and soften `web-ui-layout` `header-glow` edge blending.
- b8dd477: Complete npm package metadata (`keywords`, `homepage`, `bugs`, `author`, and `repository.directory`) to improve discoverability on npm.
- fe7cc14: Consolidate form association into a single `FormAssociationController` backed by a module-private `WeakMap`, add `setFieldVariant` and `LabelledbyController`, remove redundant `sync()` calls in `radio-group` and `segmented`, and extract `radio-group`'s availability observer into a sibling module.
- 6b4f679: Fold native dialog presence management into `modal-dialog`, guard `drawer` against bubbled child `cancel` events, deepen `defineAnchoredPanel` to own portal references, keep-alive listeners, and cancellable position updates, remove redundant `openValue` from `combobox-session`, and inline single-adapter wrappers in `menu-session`.
- Updated dependencies [b8dd477]
- Updated dependencies [f113d53]
- Updated dependencies [8c4d1cf]
- Updated dependencies [b8dd477]
- Updated dependencies [f113d53]
  - @greypan/browser-kit@4.0.0
  - @greypan/js-kit@4.0.0

## 16.4.0

### Minor Changes

- 0a4a2d7: Promote `--wui-checkbox-radius` (default `6px`) to a public CSS custom property on `<web-ui-checkbox>` so callers can customize indicator corner radius without relying on internal tokens.
- 6f9b1d2: Raise default overlay menu max-height to 280px, expose menu/dropdown/context-menu max-height CSS custom properties (`--wui-menu-max-height`, `--wui-dropdown-max-height`, `--wui-context-menu-max-height`), and add `--wui-segmented-trigger-color-checked` for customizing checked segmented trigger text color.
- ab70269: - Export `webUiCodeSplittingGroups()` and `WebUiCodeSplittingGroup` from `@greypan/web-ui/vite` to merge initial-entry Lit runtime, icon, and shared chunks in Vite 8+ (Rolldown) builds without pulling lazy route modules into the initial bundle.
  - Export `navigatePopoverLinks` directly from `@greypan/web-ui/components/popover` so on-demand consumers can import it without pulling the root barrel.
  - Support single-line placeholder ellipsis on `web-ui-input`, `web-ui-textarea`, and `web-ui-input-number`, unify the default overlay scroll `max-height` to `240px` across `web-ui-select`, `web-ui-autocomplete`, `web-ui-dropdown`, and `web-ui-context-menu`, refine default panel shadows, and add `loading="lazy"` and `decoding="async"` to `web-ui-avatar` images.
- a77ff08: Expose public CSS custom properties `--wui-glass-shadow`, `--wui-glow-inset`, `--wui-glow-direction`, and `--wui-textarea-padding`, replacing internal `--wui-internal-*` references for `.wui-glass` and `.wui-glow`, and ensure default `<web-ui-button>` without an explicit `variant` attribute receives the default `glass` button color and hover/active tokens.

### Patch Changes

- d75605e: Add Iconify icon exports for `thesvg-color:vue`, `catppuccin:typescript-react`, and `gg:size`.
- c271d9e: Polish visual contrast, focus feedback, reduced-motion consistency, and tabular digit alignment across `@greypan/web-ui`:
  
  - Adjust light `--wui-color-focus-ring` baseline from 40% to 55% accent opacity (synced across component fallbacks), dark `--wui-color-text-secondary` to `#a6a6ac`, and `--wui-color-text-placeholder` to `#828288` (light) / `#84848c` (dark).
  - Unify `overlay-motion.css` reduced-motion behavior to follow `--wui-duration-float-enter` / `--wui-duration-float-exit` (`0ms` fallback) and `--wui-scale-enter` (`1` fallback).
  - Render a keyboard focus ring on `web-ui-editable-text` when focus returns to the non-editing host, with mutually exclusive `Highlight` outlines in `forced-colors` mode.
  - Add `font-variant-numeric: tabular-nums` to `web-ui-input-number` and `web-ui-badge`, deepen clear-button hover/keyboard-focus feedback on `web-ui-input` and `web-ui-textarea`, and deduplicate `web-ui-slider` pressed/dragging thumb rules.
- 93399e7: Lighten `.wui-glow` default color-veil stops so `header-glow` and other `.wui-glow` surfaces remain visibly translucent and frosted over scrolled content instead of washing out behind a near-opaque page-color scrim.
- f35fb38: Add new Iconify icons (`lucide:gallery-vertical-end`, `vadivam:galaxy`, `vadivam:image`, `vadivam:image-off`, `withicons:shapes`, `coolicons:circle-pause`, `coolicons:circle-play-sharp`, `skill-icons:react-dark`, and `vscode-icons` brand icons) to `@greypan/web-ui`.
- b5140b5: Export `andrsrxnTextReplace`, `akarIconsPause`, `akarIconsPlay`, and `biViewList` icons from `@greypan/web-ui`.
- 2e7b4ab: Align menu items (`option` and `dropdown-item`) to default to `--wui-control-size` (`36px`) with concentric overlay panel corners (`--wui-radius-menu: 22px`), forward `--wui-control-size` into menu and combobox portals, decouple `textarea` border radius from `--wui-radius-menu`, bind `toast` `min-height` to `--wui-control-size`, and align `segmented` indicator glass corner radius to its inset height.

## 16.3.0

### Minor Changes

- 28d6be2: Add the `bindExpandingField` DOM primitive (with `ExpandingFieldBinding` and `ExpandingFieldHandle` types) for managing focus, outside-click, sibling-control click, and Escape-key dismissal on expandable toolbar fields. Exported from both the root entrypoint (`@greypan/web-ui`) and the side-effect-free `@greypan/web-ui/expanding-field` subpath.
- e2a4422: Upgrade `.wui-glow` to a general-purpose seamless edge-blending utility with center-outward radial diffusion by default and directional modifier classes (`.wui-glow-bottom`, `.wui-glow-top`, `.wui-glow-left`, `.wui-glow-right`), unify `web-ui-layout` `header-glow` onto single-layer `.wui-glow.wui-glow-bottom` without extra DOM spans, and update the default `.wui-glass` and `web-ui-collapse` peek-edge backdrop blur from `4px` to `8px`.

### Patch Changes

- 0eb595f: Refresh generated Iconify icons (`andrsrxn-inbox`, `lucide-circle-question-mark`, `lucide-clipboard-paste`, `lucide-link`) from updated `@iconify-json/*` catalogs and replace the bare `offsetWidth` layout flush in `commit-layout.ts` with `getBoundingClientRect()` for `oxlint@1.96` compliance.

## 16.2.2

### Patch Changes

- 7827f82: Upgrade `web-ui-layout` `header-glow` to a 3-layer progressive blur with eased gradient veil (8px default core blur) and add `coolicons:box` and `keyline-icons:filter` icons.

## 16.2.1

### Patch Changes

- aa84fe0: Preserve native `scrollbar-width: auto` on Apple platforms (macOS, iOS, iPadOS) inside `.wui-scroll` containers while automatically syncing `--wui-scrollbar-width: thin` on `document.documentElement` for Windows and Linux desktops.

## 16.2.0

### Minor Changes

- a4322ae: Add single-axis padding CSS tokens for `web-ui-dialog` and `web-ui-drawer`, auto-select the sole matching option on Enter in `web-ui-autocomplete` when custom values are disabled, fix `web-ui-context-menu` and submenu positioning under `page-shift`, deepen secondary surface tokens, and update `web-ui-layout` sidebar toggle icon and accent styling.

## 16.1.0

### Minor Changes

- 290ef20: Add Material Symbols motion-photos icons used by the demo global motion selector.
- 6c89185: Add the `align` property (`'left' | 'center' | 'right'`) and `SelectAlign` type to `<web-ui-select>` to support left, center, and right horizontal alignment of trigger content.

### Patch Changes

- 6564ba1: Improve danger button text contrast across light and dark appearances, remove redundant ARIA attributes from the non-focusable popover trigger wrapper, and expose live pixel-clamped `aria-valuemin`/`aria-valuemax`/`aria-valuenow` attributes on the layout sidebar resize handle.
- defe50c: Bind `ariaDialogLabel` as a property on the internal mobile drawer inside `web-ui-layout` so the non-standard `aria-dialog-label` attribute is not left on the host element.
- f1ee2a4: Scope `<web-ui-select>` `align` styling exclusively to the default trigger so that custom trigger slots, dropdown overlays, and `<web-ui-option>` items ignore `align` and preserve standard alignment.
- f995ab5: Add forced-colors fallbacks so controls, overlays, and the glass ring stay distinguishable in Windows high-contrast mode: checked and active states use Highlight/HighlightText, panels and inputs keep a visible ButtonText outline, and slider/switch thumbs use Canvas.
- 21fee83: Render the `web-ui-layout` sidebar toggle with the `codex:sidebar` icon in both the desktop collapse button and the mobile header toggle, replacing `ic:round-menu-open` and `radix-icons:panel-left-minimized`. The icon is pinned to 18px because its 24 canvas keeps a ~5px inset, so the default 16px reads one step smaller than a full-bleed icon of the same size. The collapse state no longer mirrors the glyph horizontally: the panel shape carries no direction, and a mirrored divider reads as a right-hand sidebar.
- 34fd791: Align the button palette with the macOS reference. The light accent becomes `#0088fe`, and the tinted `danger` button now takes its label from the new `--wui-color-danger-tint` token with a `#f8c9c9` surface in light mode and `#673331` in dark mode. The tint can no longer be mixed out of `--wui-color-danger`, which stays reserved for the solid danger fill, and the danger label deliberately sits near 2.8:1 against its own surface to match Apple's destructive button. A `danger` button inside a button group loses that tinted surface, so its label is mixed toward `--wui-color-text` instead and stays at AA - which means a grouped danger button no longer renders in the same red as a standalone one.
- 1472ac2: Keep toast containers within the dynamic viewport on mobile browsers that support `dvh`.

## 16.0.0

### Major Changes

- daa3121: Unify disabled auto-close behavior across `web-ui-select` and `web-ui-autocomplete`: disabling an open combobox via either the `disabled` property/attribute or an ancestor `<fieldset disabled>` (`formDisabledCallback`) now automatically closes the dropdown, dispatches `open-change` (`{ open: false }`), cancels pending open triggers, restores portal content, and releases scroll lock. Previously, `web-ui-select` kept its dropdown open and swallowed `Escape` when disabled while open; `web-ui-autocomplete` continues to keep its panel open and swallow `Escape` when `readonly` is toggled while open.
- b28190e: Unify surface `variant` (`'glass' | 'secondary' | 'ghost'`, default `'glass'`) across `web-ui-input`, `web-ui-textarea`, `web-ui-autocomplete`, `web-ui-select`, and `web-ui-input-number`, replacing `borderless` and splitting `web-ui-select`'s icon mode into a boolean `icon` attribute, and exposing `--wui-select-bg`, `--wui-select-bg-hover`, and `--wui-select-bg-active` CSS custom properties on `web-ui-select`.
  
  Breaking changes:
  
  - Remove `borderless` from `web-ui-input`, `web-ui-textarea`, and `web-ui-autocomplete`; migrate existing `borderless` usage to `variant="ghost"`.
  - Replace `web-ui-select` `variant="label" | "icon"` with the boolean `icon` attribute (aligned with `web-ui-button icon`) so `variant` controls the trigger surface (`glass`, `secondary`, `ghost`); migrate existing `<web-ui-select variant="icon">` usage to `<web-ui-select icon>`.

### Minor Changes

- 9469a31: Add the lucide circle-question-mark icon to the built-in icon registry.
- 1031cf5: Add lucide zoom-in, zoom-out, rotate-cw, rotate-ccw and check-badge icons to the built-in icon registry.

### Patch Changes

- d8f588c: Consolidate shared combobox session orchestration for `web-ui-select` and `web-ui-autocomplete` into `defineComboboxSession` (internal structural refactor with no public behavior changes).
- 2be56cd: Extract shared `defineDeclarativeOverlay` orchestration across `popover` and `tooltip` and consolidate theme/fallback overlay container resolution into `resolveOverlayRoot`.
- e369865: Extract internal `defineLabelledbyBridge` shared primitive to consolidate cross-Shadow-DOM `aria-labelledby` resolution, native `ariaLabelledByElements` fast-path binding, AccName text computation, and shared per-root observer lifecycle across `web-ui-input-number`, `web-ui-slider`, and `web-ui-autocomplete`.
- c111a7a: Consolidate shared native `<dialog>` modal lifecycle orchestration (`native-dialog-presence`, `open-overlay`, `scroll-lock`, selection clearing, and native close routing) into `defineModalDialog`, extract `trapNestedDialogTabKey` for nested modal tab trapping, and colocate single-consumer helpers (`nested-drawer-layers`, `element-height`, and `pinch-gesture`) into their owning components with no public API or behavior changes.
- 06f1560: Add the `octicon:trash-16` icon (`octiconTrash16`) to the built-in icon catalog.
- 6e4b06b: Update secondary surface background, add `--wui-color-text-placeholder`, default tooltip text color via `--wui-tooltip-color`, and add new icons (`coolicons`, `ic:outline-content-copy`, `radix-icons:trash`, `akar-icons:more-horizontal`).

## 15.0.0

### Major Changes

- d542cb6: In `<web-ui-toast>`, the string passed to `toast()` or to any shortcut is written to `heading` instead of `message`. `message` is now optional and carries the body line, `toast()` accepts a plain string as `{ heading }`, and the shortcuts take the heading as their first argument with body text in `options.message`. The heading renders as a single line, so multi-line details belong in `message`.
  
  Migration: `toast('Body text', { heading: 'Title' })` becomes `toast('Title', { message: 'Body text' })`. Callers that only ever passed one short line need no change.

### Minor Changes

- c1bd2ea: - Add `drag-handle-only` prop to `web-ui-drawer` to restrict drag hit-testing and resize cursor to the drag handle area.
  - Dispatch `sidebar-width-change` immediately on keyboard splitter adjustments (`ArrowLeft`/`ArrowRight`/`Home`/`End`) in `web-ui-layout`.
  - Prevent `web-ui-textarea` with `autosize` from collapsing to `0px` height when mounted inside a hidden container.
- f91fd13: Center the autocomplete dropdown by default: `placement` now defaults to `bottom` (panel centered below the trigger) instead of `bottom-start`. Set `placement="bottom-start"` explicitly to keep the previous left-aligned expansion.
  
  Theme the scrollbar of every scrollable container: the native scrollports of `web-ui-textarea` and the `web-ui-editable-text` editor, the toast container created inside an explicit `options.container`, and the `web-ui-popover` panel now adopt the shared scrollbar styles. Popover panels scroll when `--wui-popover-max-height` is set; the panel stays unconstrained by default, matching the previous behavior.
  
  Adjust empty-state spacing: the gap between the icon and the title grows to 16px, and the gap between the title and the description shrinks to 4px.
- 31ecd4e: Add `.wui-no-select` and `.wui-selectable` utilities to `@greypan/web-ui/classes.css` as the shared selection policy, and apply non-selectable chrome to the layout resize handle and drawer drag surfaces.

### Patch Changes

- 7922e8b: Keep the icon-to-first-segment gap (`--wui-empty-title-margin-top`, 16px) when `<web-ui-empty>` renders a description without a title instead of collapsing to the 4px title-to-description gap.
- e454d58: The dark-mode raised `<web-ui-segmented>` now mirrors the same bg swap equation as light mode: the track takes the concave variant's indicator surface (`#3a3a3c`) and the selected indicator takes the concave variant's track surface (`#2c2c2e`), so the indicator sits one step darker than the track — the light/dark direction is inverted while the cross-variant equation stays identical.
- 8539e7f: Adjust `<web-ui-drawer>` `page-shift` from geometric decay (`16vw`/`16vh` base) to an uncapped logarithmic curve `10 * log2(1 + n)` (`10vw`/`10vh` for the first layer, steeper tail increments for stacked layers), updating `<web-ui-layout>` mobile drawer docs and tests accordingly.
- d13b67a: The dark-mode raised `<web-ui-segmented>` indicator now uses the control surface (`#3a3a3c`, the same light gray as the secondary button) instead of the page color. `<web-ui-select>` defaults back to `bottom-start`, so the panel again opens below the trigger aligned to its left edge; pass `placement="bottom"` to center it.
- Updated dependencies [c1bd2ea]
  - @greypan/js-kit@3.3.0
  - @greypan/browser-kit@3.1.3

## 14.4.0

### Minor Changes

- b940932: Add the `wordpress:dashboard` icon to the built-in icon registry.

## 14.3.0

### Minor Changes

- 22821d7: Add `--wui-layout-sticky-top` to `<web-ui-layout>` so sticky sidebars and headers offset cleanly below custom application title bars.

### Patch Changes

- 66e6c29: Release `<web-ui-collapse>` peek masks and glow pseudo-elements once an expansion settles open.
- 092fe6d: Hide the `prefix` slot while `<web-ui-button>` is `loading` so the spinner replaces the leading icon instead of rendering both side by side.
- a050c3c: Soften the light-mode `--wui-shadow-glass` token so `.wui-glass` surfaces cast a subtler outer shadow.
- 5f4a9b4: Strengthen primary `<web-ui-button>` hover and active contrast, enable bidirectional overflow scrolling in `<web-ui-drawer>`, and tighten the `<web-ui-layout>` sidebar toggle top margin.
- 7df0afc: Lighten light-mode neutral surface tokens (control, track, segmented, and sidebar), soften light-mode glass outer and handle shadows, and darken the secondary button background half a step.
- 2dabb72: Extract the shared `MenuSession` module under `shared/menu-session/` and migrate `WebUiContextMenu` onto it, unifying multi-level submenu lifecycle, portal reconciliation, scroll lock, overlay arbitration, and keyboard/hover interactions.
- af56165: Migrate `WebUiDropdown` onto `shared/menu-session/` and remove the superseded `shared/menu-behavior/` and `shared/menu-portal/` modules.

## 14.2.0

### Minor Changes

- 1f63434: Support double-clicking the `<web-ui-drawer>` drag handle (`.wui-drawer-drag-zone` and `.wui-drawer-drag-edge`) when `fullable` and `draggable` are enabled to toggle between the viewport-filling full state and default size.
- 841a139: Add the boolean `no-reveal` attribute to `<web-ui-theme>` so appearance changes commit directly without triggering the circular View Transitions reveal.

### Patch Changes

- a0ea072: Use GPU-composited `translate3d` positioning for `<web-ui-progress>` indicator transitions in determinate mode to avoid layout reflows on frequent updates.

## 14.1.1

### Patch Changes

- ce42869: Use native scrollbars on coarse-pointer devices (phones and tablets) so component scroll containers restore default platform scrollbar width and colors.

## 14.1.0

### Minor Changes

- a626394: Add a `closed` event to `<web-ui-dialog>`, dispatched once after the exit animation finishes and the native dialog leaves the top layer.
- f4dfec1: Add a `fullable` property to `<web-ui-drawer>` (requires `draggable`) so outward drags or quick flicks snap the drawer to a viewport-filling form, tune drag-to-close distance (35%) and flick velocity (350px/s) thresholds, and add `onDepthChange` to nested drawer layer stacking.

### Patch Changes

- f4dfec1: Fix `imagePreview()` navigating an extra image during swipe settle and ending settle early on nested transform transitions.

## 14.0.0

### Major Changes

- c04b96d: Rename `--wui-layout-mobile-toggle-inset` to `--wui-layout-mobile-toggle-left` (no compatibility alias) and add `--wui-layout-mobile-toggle-right` and `--wui-layout-mobile-toggle-bottom` alongside `--wui-layout-mobile-toggle-top`.

  ```css
  /* Before */
  web-ui-layout {
    --wui-layout-mobile-toggle-inset: 12px;
  }

  /* After */
  web-ui-layout {
    --wui-layout-mobile-toggle-left: 12px;
  }
  ```

### Minor Changes

- c04b96d: Lift overflow clipping on `<web-ui-collapse>` once the expand transition settles so focus rings, shadows, and intentional horizontal overflow remain visible.
- c04b96d: Make `<web-ui-slider>` tick marks clickable so clicking a tick selects the nearest tick value, and expand the slider thumb pill only when a press starts directly on the thumb.

### Patch Changes

- c04b96d: Replace the browser focus outline on the `<web-ui-layout>` sidebar resize handle with the 3px accent bar, and draw a theme-aware hairline ring on the `<web-ui-slider>` thumb for legibility on light surfaces.

## 13.0.0

### Major Changes

- 57f4091: Open `<web-ui-context-menu>` with a Space key hold and retain the ContextMenu key; remove the `Shift+F10` shortcut.
- 57f4091: Add `sport` mode to `<web-ui-progress>` and remove `indeterminate`, `--wui-progress-indeterminate-duration`, and the `wui-progress-indeterminate` keyframes.

### Minor Changes

- 57f4091: Add a neutral control shade token and subtly cool-gray interaction states for light navigation and secondary buttons.

### Patch Changes

- 57f4091: Keep toast notifications and portal overlays inside modal dialogs positioned relative to the viewport during drawer page-shift motion.
- 57f4091: Unify neutral surfaces and text around a subtly cool gray palette, restore pressed button and segmented feedback when pointers leave in WebKit, and export additional scan, stop, Finder, and navigation icons.

## 12.4.0

### Minor Changes

- fe802db: Add configurable component sizing for switches, badges, menu items, step buttons, and built-in clear and close buttons, and refine mobile layout and drawer geometry.

### Patch Changes

- fe802db: Use white foregrounds for accent actions in dark mode, adopt the CodeX check icon for checkboxes, support configurable selection control sizes, and keep dialog and drawer controls keyboard reachable.
- f966cdc: Move `@iconify/types` to `dependencies` so consumers can resolve `IconifyIcon` in published type declarations.
- Updated dependencies [f966cdc]
  - @greypan/browser-kit@3.1.2

## 12.3.0

### Minor Changes

- 53fa534: Redesign `trigger` across the overlay family (`web-ui-tooltip`, `web-ui-popover`, `web-ui-dropdown`, `web-ui-select`, `web-ui-autocomplete`) on a shared `defineTriggerController` state machine (`click`, `hover`, `focus`, `none`, string-only), add `show-delay` / `hide-delay`, replace `web-ui-dropdown`'s `openMenu()` / `closeAll()` with `show()` / `hide()`, and rename `web-ui-select`'s appearance prop from `trigger` to `variant`.
- 53fa534: Gate automatic overlay opening on content presence across `autocomplete`, `select`, `dropdown`, `popover`, and `tooltip`.
- f27a2c1: Make `<web-ui-layout>` `mobile` a controlled boolean property and remove `mobile-change`; change the default `<web-ui-icon>` size from `18px` to `16px`; default tooltip triggers to hover-only; align overlay dismissal with enabled triggers; add input autofill hints, configurable autocomplete input slots, configurable popover panel padding, and a popover link arrow-key navigation helper.
- f05a76b: Add a `separator` prop to `<web-ui-grouped-text>` rendered via CSS generated content so copy and find keep the continuous value, and export `iconGallery` from `@greypan/web-ui/icons`.

### Patch Changes

- f27a2c1: Export additional icons (`ci:settings-future`, `lucide:house`, `lucide:shopping-cart`, `tabler:tag-plus`, `tabler:clock-plus`) and guard theme view-transition reveals against repeated input.
- 53fa534: Center `<web-ui-grouped-text>` separator spacing between groups and align keyboard active styling with hover for `web-ui-option` and `web-ui-dropdown-item`.
- Updated dependencies [7eefb10]
  - @greypan/js-kit@3.2.0
  - @greypan/browser-kit@3.1.1

## 12.2.0

### Minor Changes

- 009b99a: Add `<web-ui-grouped-text>` for visually grouping card numbers, phone numbers, and amounts via `letter-spacing` while keeping selection and clipboard copy on the original continuous string.
- 009b99a: Support multi-gesture `trigger` sets on `<web-ui-popover>` and `<web-ui-tooltip>`.
- 009b99a: Add the imperative `shake()` feedback helper and `page-shift` support on `<web-ui-drawer>` (also enabled on `<web-ui-layout>`'s mobile sidebar drawer).

### Patch Changes

- 009b99a: Hide `<web-ui-autocomplete>`'s empty dropdown panel immediately instead of fading out an empty padded strip.

## 12.1.0

### Minor Changes

- 0e77c22: Add `<web-ui-progress>` for linear progress with custom ranges, optional percentage readout, ARIA synchronization, and public CSS parts.
- 0e77c22: Add `sidebar-collapsible` and `--wui-layout-viewport-height` to `<web-ui-layout>`, `--wui-toast-top-offset` to toast containers, `trigger="icon"` to `<web-ui-select>`, and replace `<web-ui-dialog>`'s `horizontal` boolean with `footer-orientation` (`vertical` | `horizontal`).
- 425a950: Add `placement` (default `bottom-start`) to `<web-ui-select>` and `<web-ui-autocomplete>`.
- 0e77c22: Make imperative spinner overlays non-modal and pointer-transparent, forward `aria-label` in `<web-ui-segmented-trigger>`, and export additional icons (`ant-design:sync-outlined`, `ic:round-menu-open`, Lucide, and Tabler glyphs).

### Patch Changes

- 0e77c22: Keep `<web-ui-dialog>` footer and `<web-ui-select>` trigger slots layout-only without child-specific sizing overrides.

## 12.0.0

### Major Changes

- 137c540: Remove the `@greypan/web-ui/scrollbars` and `@greypan/web-ui/scrollbars.css` subpaths and the optional `overlayscrollbars` peer dependency. Scrollbars now use native CSS via `--wui-scrollbar-handle`, mirrored onto `documentElement` by `<web-ui-theme>`.

  ```css
  html {
    scrollbar-color: var(--wui-scrollbar-handle) transparent;
  }
  ```

### Minor Changes

- aebf774: Trap Tab focus inside `<web-ui-dialog>` and `<web-ui-drawer>`, associate open tooltips via `aria-description`, forward `aria-label` in segmented controls, and unify built-in accessible names behind a fixed-English table with `aria-*` override props (`aria-close-label`, `aria-dialog-label`, `aria-clear-label`, `aria-decrease-label`, `aria-increase-label`, and `ariaLabels` on `imagePreview` / `layout`).
- 9787a15: Remove `"./package.json"` from the package `exports` map.
- 8cb3f56: Add `no-sidebar` to `<web-ui-layout>` to render banner, header, content, and tabbar regions without sidebar chrome.

### Patch Changes

- 8cb3f56: Complete toast dismissal once from its panel transition or fallback and cancel pending dismissals on disconnect or re-show.
- Updated dependencies [9787a15]
- Updated dependencies [8cb3f56]
  - @greypan/js-kit@3.1.0
  - @greypan/browser-kit@3.1.0

## 11.2.0

### Minor Changes

- be69536: Remove `<web-ui-empty>`'s `size` prop in favor of granular CSS custom properties (`--wui-empty-icon-size`, `--wui-empty-icon-color`, `--wui-empty-icon-opacity`, `--wui-empty-title-*`, `--wui-empty-description-*`) and switch the default glyph to inline `andrsrxn:inbox`.
- be69536: Standardize disabled state on `disabled` alone: `<web-ui-button>` no longer delegates `aria-disabled` or blocks clicks via `aria-disabled="true"`, and `<web-ui-collapse>` applies `disabled` directly to its trigger while dropping cross-shadow `aria-controls`.

## 11.1.0

### Minor Changes

- 6baecc3: Export `@greypan/web-ui/classes.css` with reusable `.wui-glow` and `.wui-glass` surfaces (plus `--wui-glass-blur` and `--wui-glass-saturation`), and keep `<web-ui-layout>` `header-glow` flush with header edges.
- fea85a3: Add a `color` property to `<web-ui-spinner>` defaulting to the theme secondary text color.
- de69393: Add `--wui-color-on-danger` to `<web-ui-theme>` for badge count text.
- 046addb: Align dark-mode raised `<web-ui-segmented>` contrast and introduce `--wui-color-surface-segmented-track`.

### Patch Changes

- 9eec040: Improve accessibility, keyboard navigation, focus restoration, and positioning across `input`, `textarea`, `input-number`, `radio-group`, `checkbox`, `switch`, `segmented`, `select`, `autocomplete`, `dropdown`, `dialog`, `collapse`, `slider`, `tooltip`, `toast`, `avatar`, `badge`, `back-top`, `button`, `button-group`, `editable-text`, `image-preview`, `middle-ellipsis`, `spinner`, and `svg-draw-lines`.

## 11.0.0

### Major Changes

- 2d6d7e6: Switch all built-in component accessible names and native form validation strings to English.
- 2d6d7e6: Redesign the `<web-ui-slider>` thumb as a resting circle that elongates into a capsule on press/drag; rename `--wui-slider-thumb-height` to `--wui-slider-thumb-thickness`, `--wui-slider-thumb-width` to `--wui-slider-thumb-length`, and remove `--wui-slider-height`.

## 10.2.1

### Patch Changes

- ed17d76: Align value clamping, `change` event emission, `precision` formatting, element-identity group selection, and keyboard activation across `slider`, `input`, `input-number`, `switch`, `radio-group`, and `checkbox-group`.

## 10.2.0

### Minor Changes

- 3f185aa: Lower the default `--wui-scale-enter` for anchored floating panels, toasts, and image preview from `0.95` to `0.9`.

### Patch Changes

- 3f185aa: Measure untransformed dimensions when deciding which side `<web-ui-context-menu>` opens a submenu on.

## 10.1.2

### Patch Changes

- 450e918: Scope `<web-ui-context-menu>` item activation using `event.eventPhase` so calling `close()` inside an item callback reliably exits the top layer first.
- 1e2a277: Anchor the long-press trailing-event absorption window to `pointerup` rather than menu open time.

## 10.1.1

### Patch Changes

- f083706: Apply the blurred fade treatment to `<web-ui-collapse>` peek edges, style internal component scrollbars with the shared theme, remove the rounded background box behind `<web-ui-empty>` icons, lighten the light-mode resting scrollbar thumb, and sync `<web-ui-segmented>` drag indicator width with the hovered trigger.

## 10.1.0

### Minor Changes

- 9416d30: Add the `@greypan/web-ui/vite` entry exporting `webUiOptimizeDeps` for Vite dependency pre-bundling.

## 10.0.0

### Major Changes

- 3adfd77: Add a `header` chrome slot to `<web-ui-dialog>` aligned with `<web-ui-drawer>` and replace the `body` escape hatch with the `headless` boolean attribute.

## 9.1.0

### Minor Changes

- 617457a: Add `<web-ui-middle-ellipsis>` for single-line middle text truncation preserving head and tail characters.
- 617457a: Expose mobile viewport state on `<web-ui-layout>` and add the `@greypan/web-ui/scrollbars` subpath.

### Patch Changes

- 617457a: Fix dark-mode `<web-ui-context-menu>` fallback colors, `<web-ui-dialog>` / `<web-ui-drawer>` content overflow and stray focus rings, `<web-ui-dialog closable>` close button offsets, Safari `header-glow` top bleed, scrollbar auto-hide delay, and input placeholder typography.

## 9.0.0

### Major Changes

- 3c81816: Change `--wui-dialog-max-height` to cap the dialog content area, close `<web-ui-autocomplete>` when filtering yields no matches, change `<web-ui-empty>` `size` to a pixel number (default `56`), reorganize glass custom properties by layer, and stop components from auto-registering sibling custom elements.

### Minor Changes

- 3c81816: Add `commit-on-unmount` to `<web-ui-editable-text>`, `long-press` to `<web-ui-context-menu>`, `closable` to `<web-ui-dialog>`, `select()` to `<web-ui-input>`, `readonly` to `<web-ui-editable-text>`, `resolved-appearance` to `<web-ui-theme>`, logarithmic nested drawer peek (`--wui-drawer-nested-peek-base`), `--wui-layout-sidebar-toggle-width`, `--wui-button-group-divider-length`, and typography/spacing scale tokens on `<web-ui-theme>`.

### Patch Changes

- 3c81816: Make `<web-ui-context-menu>` modal via native `<dialog>` with Floating UI positioning and safe-area clamping; fix form-associated disabled recovery, form submit/reset forwarding, drawer drag-zone header/footer yielding, scroll lock without zeroing `window.scrollY`, accent-derived `--wui-color-focus-ring`, Iconify 16x16 fallback sizing, empty label gap collapse on radio/checkbox, textarea autosize recomputation, and theme view-transition stability; remove unused `--wui-layer-base` and `--wui-layout-header-glow-color`.
- Updated dependencies [3c81816]
  - @greypan/js-kit@3.0.1
  - @greypan/browser-kit@3.0.1

## 8.0.0

### Major Changes

- 62bdbec: Remove the `transition` prop from `<web-ui-theme>` in favor of automatic View Transitions gated by reduced-motion preferences.

### Minor Changes

- 62bdbec: Add `<web-ui-editable-text>` (with `select()`), add a `trigger` slot to `<web-ui-autocomplete>`, mirror `<web-ui-theme>` `--wui-color-page` onto `document.documentElement`, and add `variant` (`inset` | `raised`) to `<web-ui-segmented>`.

### Patch Changes

- 62bdbec: Keep anchored overlay panels registered through exit transitions, restore dark-mode menu/sidebar translucency, and fix theme view-transition stylesheet capture ordering.

## 7.0.0

### Major Changes

- 5be1ee4: Replace toast deduplication-and-drop with upsert semantics and remove `toast.updateMessage()`.

### Minor Changes

- 5be1ee4: Align drawer drag-to-close velocity with swipe-dismiss semantics, add `direction` to `<web-ui-radio-group>` and `<web-ui-checkbox-group>`, add reverse/manual playback options to `<web-ui-svg-draw-lines>`, arbitrate Escape to close only the innermost overlay, and internalize theme transitions inside `<web-ui-theme>`.

### Patch Changes

- 5be1ee4: Consolidate open-overlay ownership, fix modal reconciliation on DOM reattachment, refine toast hover pause and timers, align selection-control shells, and tune dialog entrance scale defaults.

## 6.4.0

### Minor Changes

- 4151251: Align overlay motion timing and scale defaults across floating panels and expose missing motion custom properties.

### Patch Changes

- 4151251: Flatten pressed and dragging handle shadows on `switch`, `segmented`, and `slider`.

## 6.3.1

### Patch Changes

- fc05655: Make `<web-ui-svg-draw-lines>` layout-neutral so wrapping an icon introduces no extra box height or vertical shift.

## 6.3.0

### Minor Changes

- a00fc1b: Add imperative `imagePreview()` with pan, pinch/wheel zoom anchored at the cursor/midpoint, and opt-in presentation controls (`nav`, `toolbar`, `closable`, `indicator`, `swipe`, `noScrollLock`, `noBackdropClose`); add `peek` to `<web-ui-collapse>`; retire `--wui-duration-menu-enter/exit` and `--wui-duration-overlay-enter/exit` in favor of dedicated motion tokens.

### Patch Changes

- a00fc1b: Fix iOS Safari dialog/backdrop/touch drag compatibility, prevent orphaned empty popover portals, add composition-aware overlay ownership and async positioning generation guards, add configurable dialog spacing tokens, and refine pressed glass handles.

## 6.1.0

### Minor Changes

- d0a9f32: Expose drawer drag zone/bar tokens (`--wui-drawer-drag-zone-size`, `--wui-drawer-drag-bar-thickness`, `--wui-drawer-drag-bar-length`), add semantic radius tokens (`--wui-radius-control`, `--wui-radius-menu`, `--wui-radius-overlay`), align observable token fallbacks, and remove the non-existent `./icons/*` subpath export.

### Patch Changes

- d0a9f32: Consolidate shared overlay/menu/combobox/form-association helpers and fix input focus-ring transitions.
- Updated dependencies [d0a9f32]
  - @greypan/browser-kit@3.0.0
  - @greypan/js-kit@3.0.0

## 6.0.0

### Major Changes

- c310d9f: Remove `--wui-layout-sidebar-bg` in favor of `--wui-color-surface-overlay`, and rename `<web-ui-drawer>`'s `request-only` prop to `controlled` (no alias).

### Minor Changes

- c310d9f: Add desktop sidebar drag-to-resize on `<web-ui-layout>`, `draggable` / nested stacking / `--wui-drawer-inset` on `<web-ui-drawer>`, `controlled` on `<web-ui-dialog>`, single-element two-slot `<web-ui-collapse>`, `allow-custom-value` and empty slot on `<web-ui-autocomplete>`, ghost-form borderless inputs, and unified drag gestures on `switch`, `segmented`, and `slider`.

### Patch Changes

- c310d9f: Align shared `--wui-control-size` baseline to `36px`, resolve portal overlays inside open native dialogs with live framework rendering support, isolate `.wui-glass` inherited variables, fix drawer rebound spring `fill: 'both'`, and make hover/active backgrounds instant.
- Updated dependencies [c310d9f]
  - @greypan/browser-kit@2.2.0

## 4.0.0

### Major Changes

- 1e52bc4: Refactor CSS custom property contracts with no compatibility aliases:

  ```css
  /* Selected token renames */
  /* --wui-color-text-muted        -> --wui-color-text-secondary */
  /* --wui-color-text-faint        -> --wui-color-text-tertiary */
  /* --wui-focus-ring              -> --wui-color-focus-ring + --wui-focus-ring-width */
  /* --wui-button-size             -> --wui-control-size */
  /* --wui-shadow-pop              -> --wui-shadow-panel */
  /* --web-ui-back-top-*           -> --wui-back-top-* */
  ```

### Patch Changes

- 1e52bc4: Unify native form-associated control `reset()` and state restoration lifecycles, and derive `<web-ui-button-group>` child styling internally instead of injecting `group`/`last`/`direction` attributes.
- Updated dependencies [1e52bc4]
  - @greypan/js-kit@2.0.0
  - @greypan/browser-kit@2.0.0

## 3.0.0

### Major Changes

- 28a8dc5: Narrow framework type integrations (remove global Vue `ComponentCustomProps` augmentation and React lowercase `oninput`/`onchange` aliases, require `@types/react >= 19` and `vue >= 3.5`, add `WebUiEvent<Component, EventName>`), and stop group-managed child controls (`checkbox`, `radio`, `segmented-trigger`) from bubbling duplicate `input`/`change` events outside their parent group.

### Minor Changes

- 28a8dc5: Add `readonly` to `web-ui-input`, `web-ui-input-number`, and `web-ui-autocomplete`, and dispatch composed `change` events across shadow boundaries on form text/number controls.

### Patch Changes

- 28a8dc5: Fix overlay width calculation and theme-scoped portal mounting for `select`, `autocomplete`, and `dropdown`.

## 2.1.2

### Patch Changes

- 7db6d3e: Standardize custom element boolean attributes and replace default-true properties with semantic opt-out attributes.

## 2.1.0

### Minor Changes

- fff1c60: Fix React custom element JSX event typings to use exact event names (`onopen-change`, `ontoast-close`).

### Patch Changes

- fff1c60: Propagate disabled state from `checkbox-group`, `radio-group`, and `segmented` to child controls without mutating child `disabled` properties.

## 2.0.0

### Major Changes

- 0a50d35: Standardize public component contracts on Pointer Events, native form association, and unified `input`/`change` events: rename `<web-ui-switch>` `open` to `checked`, remove `open-change` / `update:checked` / `value-changed` / `visible-change` and `<web-ui-switch>` `show()`/`close()`, and migrate mouse hover/down handlers to pointer events.

## 1.4.0

### Minor Changes

- be4008b: Replace the `react` peer dependency with `@types/react` and standardize workspace dependency externalization.
- Updated dependencies [be4008b]
  - @greypan/browser-kit@1.7.2
  - @greypan/js-kit@1.6.2

## 1.0.1

### Patch Changes

- Updated dependencies
  - @greypan/browser-kit@1.0.1
