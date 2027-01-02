// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/web-ui" },
  { label: 'h2', id: 'section-2', content: "19.2.0" },
  { label: 'h3', id: 'section-3', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "092e1bd: - <code>web-ui-badge</code>: expose <code>--wui-badge-font-size</code> (default <code>var(--wui-font-size-caption, 12px)</code>) and <code>--wui-badge-font-scale</code> (default <code>0.85</code>) CSS custom properties for numeric badge typography without affecting dot mode, and tighten default <code>--wui-badge-size</code> from <code>18px</code> to <code>16px</code>" },
    { label: 'li', content: "3d96a60: Remove <code>background-color</code> and <code>color</code> transitions on <code>.token-remove</code> and <code>.token-overflow</code> in shared token-selection styles so hover and active states switch instantaneously." }
    ]
  },
  { label: 'h3', id: 'section-4', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "91c964c: Optimize <code>web-ui-middle-ellipsis</code> text measurement hot path with batched microtask reads and offscreen Canvas 2D measurement (falling back to DOM Range when needed), and short-circuit <code>HeaderGlowScrollController</code> deep-scroll updates to avoid repeated <code>getBoundingClientRect()</code> calls during steady-state scrolling." },
    { label: 'li', content: "620753c: Prevent hovering or pressing inner token controls (<code>+N</code> overflow pill, token pills/remove buttons, and clear button) in <code>web-ui-multi-select</code> and <code>web-ui-combobox</code> from darkening or highlighting the outer control container." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [620753c]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/icons@0.3.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-5', content: "19.1.0" },
  { label: 'h3', id: 'section-6', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b83ab6c: Keep image preview placeholders and full images in the same render box when <code>width</code> and <code>height</code> are omitted. Entries with a <code>placeholder</code> but no intrinsic dimensions now fit both the placeholder and the full image to the stage with <code>contain</code>, so the preview no longer jumps in size when the full image finishes loading; pan bounds, backdrop close, and double-click zoom continue to follow the visible image content instead of the letterbox area." },
    { label: 'li', content: "4469da5: Keep the <code>web-ui-button-group</code> glass track backdrop brightness constant at the calibrated glass hover tier so hovering or pressing a member button only darkens that member's own state layer instead of dimming the entire group track, including in WebKit." },
    { label: 'li', content: "b37dac1: Show a centered <code>variant=\"box\"</code> spinner in <code>web-ui-image-preview</code> while full images with a <code>placeholder</code> are still loading (with optional <code>ariaLabels.loading</code> override), and enable <code>user-select: text</code> on multi-select <code>.token-label</code> text in <code>web-ui-combobox</code> and <code>web-ui-multi-select</code> without triggering accidental dropdown opens or overflow popover dismissal." },
    { label: 'li', content: "fae3272: Apply progressive-enhancement CSS <code>text-wrap: balance</code> to centered short copy and prop-rendered overlay headings (<code>web-ui-empty</code> title and description, <code>web-ui-spinner</code> box and imperative overlay descriptions, <code>web-ui-dialog</code> <code>.wui-dialog-heading</code>, and <code>web-ui-drawer</code> <code>.wui-drawer-heading</code>) to reduce orphan words on wrapped lines without changing public APIs." }
    ]
  },
  { label: 'h3', id: 'section-7', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "20f5f8c: Render <code>image-preview</code> full image at full opacity directly over its placeholder for progressive top-to-bottom streaming decode (while retaining the centered <code>box</code> spinner until load/error), and prevent hovering/selecting multi-select token labels from dimming or highlighting the control." },
    { label: 'li', content: "87cbdcb: Suppress stale focus rings when pointer-opened overlays (<code>web-ui-dialog</code>, <code>web-ui-drawer</code>, <code>web-ui-image-preview</code>, <code>web-ui-context-menu</code>, <code>web-ui-dropdown</code>, and <code>web-ui-popover</code>) close and return focus after exceeding the 1000ms pointer window, and add Light DOM <code>[data-wui-pointer-focus]:focus-visible</code> suppression in <code>@greypan/web-ui/classes.css</code> while preserving keyboard focus rings and <code>@media (forced-colors: active)</code> outlines." },
    { label: 'li', content: "75a75e0: Switch <code>pointer-focus</code> <code>onKeyDown</code> keyboard-modality detection from a key whitelist to an exclusion list (ignoring pure modifier/lock keys, <code>Escape</code>, <code>Ctrl</code>/<code>Meta</code>/<code>Alt</code> shortcuts, and media keys while preserving <code>Shift+F10</code> and normal character/edit/function keys)." }
    ]
  },
  { label: 'h2', id: 'section-8', content: "19.0.0" },
  { label: 'h3', id: 'section-9', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "ae1eb63: Remove the <code>./icons</code> subpath export, <code>iconGallery</code> export, and bundled icon generator from <code>@greypan/web-ui</code>. Components now consume icons from the standalone <code>@greypan/icons</code> package (<code>dependencies</code>), <code>webUiCodeSplittingGroups()</code> matches <code>@greypan/icons/dist/generated/*</code>, and the icon gallery demo section is retired." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "7510f77: Replace the single checkbox/radio group gap tokens with symmetric direction-specific tokens, add a shared selection-control gap token, and improve button accessibility and truncation." },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Replace <code>--wui-checkbox-group-gap</code> with <code>--wui-checkbox-group-vertical-gap</code> (default <code>var(--wui-space-2)</code>, <code>8px</code>) and add <code>--wui-checkbox-group-horizontal-gap</code> (default <code>var(--wui-space-4)</code>, <code>16px</code>)." },
        { label: 'li', content: "Replace <code>--wui-radio-group-gap</code> with <code>--wui-radio-group-vertical-gap</code> (default <code>var(--wui-space-2)</code>, <code>8px</code>) and add <code>--wui-radio-group-horizontal-gap</code> (default <code>var(--wui-space-4)</code>, <code>16px</code>)." },
        { label: 'li', content: "The old <code>--wui-checkbox-group-gap</code> and <code>--wui-radio-group-gap</code> tokens are removed." },
        { label: 'li', content: "Add <code>--wui-selection-control-gap</code> (default <code>var(--wui-space-2)</code>, <code>8px</code>) shared by checkbox and radio, tightening the indicator-to-label gap from <code>10px</code> to <code>8px</code>." },
        { label: 'li', content: "All five tokens remain overridable on the control/group element or an ancestor inside <code>&lt;web-ui-theme></code>." },
        { label: 'li', content: "<code>web-ui-button</code>: delegate <code>aria-pressed</code> to the internal native button, and truncate the label with an ellipsis when the host width is constrained while keeping prefix and suffix icons visible." }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-10', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b2276d6: Restore hover and active background feedback on <code>web-ui-button</code> when <code>aria-expanded=\"true\"</code>: the attribute now conveys expansion semantics only and no longer pins the resting background to <code>--wui-button-bg-active</code> or suppresses the hover/active state." },
    { label: 'li', content: "89124a7: Support optional <code>placeholder</code>, <code>width</code>, and <code>height</code> fields on <code>ImagePreviewItem</code> so thumbnails can display immediately while the full image loads and fade away after it finishes." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "729bd4d: - <code>web-ui-button</code>: apply active background and active glass brightness when <code>aria-expanded=\"true\"</code> (non-disabled), matching <code>web-ui-select[open]</code>." },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "<code>web-ui-segmented</code>: expose <code>--wui-segmented-trigger-flex</code> (default <code>1 1 0%</code>) so <code>full</code> callers can opt into content-proportional trigger widths." }
        ]
      }
      ]
    },
    { label: 'li', content: "b9d2005: Update <code>web-ui-popover</code> narrow-viewport <code>max-width</code> from <code>min(90vw, 400px)</code> to <code>min(calc(100vw - 24px), 400px)</code> so small screens keep a fixed 12px horizontal margin on each side instead of losing extra width proportionally." },
    { label: 'li', content: "4c453b3: Keep the <code>web-ui-segmented</code> inset track backdrop brightness constant at the calibrated glass hover tier so hovering an unselected trigger shows its own state layer without dimming the entire track, including in WebKit." },
    { label: 'li', content: "89124a7: Stop truncating <code>toast</code> headings and messages (use <code>overflow-wrap: anywhere</code> for natural wrapping), align icons to the top while keeping action buttons vertically centered with matching left padding, and pin timestamps to the top-right of the body column." },
    { label: 'li', content: "cea37db: Add <code>material-symbols:extension-outline-sharp</code> icon export (<code>materialSymbolsExtensionOutlineSharp</code>)." },
    { label: 'li', content: "dbb5ae3: Contain wheel scrolling within open dropdown and select menus and add an optional <code>takeFocus</code> flag to <code>WebUiDropdown.show()</code>." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "6a6d7ab: - <code>web-ui-segmented</code>: add <code>full</code> boolean property to stretch to container width with equal-width <code>&lt;web-ui-segmented-trigger></code> items" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "<code>web-ui-badge</code>: expose <code>--wui-badge-bg</code> CSS custom property for custom badge/dot background colors" },
        { label: 'li', content: "<code>web-ui-popover</code>: resolve interactive descendant trigger when <code>slot=\"trigger\"</code> is a wrapper element (such as <code>&lt;web-ui-badge></code>) and reliably restore focus to inner shadow buttons on Escape" }
        ]
      }
      ]
    },
    { label: 'li', content: "a12b702: Add a <code>variant</code> property (<code>'icon' | 'box'</code>, defaulting to <code>'icon'</code>) and matching <code>WebUiSpinner.show({ variant })</code> option to <code>web-ui-spinner</code> (<code>SPINNER_VARIANTS</code> / <code>SpinnerVariant</code>). <code>variant=\"box\"</code> renders an iOS HUD-style translucent dark rounded backdrop with centered light foreground and vertical description layout so spinners remain legible over images and busy surfaces, customizable via <code>--wui-spinner-box-bg</code> and <code>--wui-spinner-box-color</code>." },
    { label: 'li', content: "4d5ce8d: Add an optional <code>onClose</code> callback to <code>toast</code> options that fires once when a toast finishes closing, including the close reason (<code>auto</code>, <code>manual</code>, <code>programmatic</code>, or <code>clear</code>)." }
    ]
  },
  { label: 'h3', id: 'section-11', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9200526: Improve npm package metadata (<code>description</code>, <code>keywords</code>) and README badges and related-package links for better discoverability." },
    { label: 'li', content: "77c764e: Scale back the state backdrop-filter brightness of <code>.wui-glass</code> surfaces on hover/active so WebKit's unclamped background brightening no longer washes out the state tint on white pages. Covers standalone and grouped glass buttons, selection controls (checkbox/radio), field controls and their inner clear/step/token buttons (input, textarea, input-number, select, multi-select, combobox), segmented tracks, and the image-preview toolbar. High-opacity overlay panels keep the base brightening because their measured WebKit deviation is below the perceptible threshold." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "8674ec5: Fix three edge-case bugs in <code>web-ui-multi-select</code> and shared token selection:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Scroll the active option into view during keyboard navigation and keyboard-triggered overlay open in <code>web-ui-multi-select</code>." },
        { label: 'li', content: "Enforce the <code>max-tags</code> upper bound (clamping negative values to <code>0</code>) in <code>resolveEffectiveVisibleCount</code> even when a previous layout measurement is cached." },
        { label: 'li', content: "Align <code>web-ui-multi-select</code> portal dynamic node migration with initial content migration by migrating all child elements (<code>Array.from(this.children)</code>)." }
        ]
      }
      ]
    },
    { label: 'li', content: "b70cf37: Make custom element registration idempotent via an internal <code>@customElement</code> decorator so re-importing the library under a shared host runtime logs a version-conflict warning instead of throwing <code>NotSupportedError</code>." },
    { label: 'li', content: "b3e55fa: Refactor glass hover/active state synchronization for <code>button-group</code> and <code>segmented</code> into a shared internal module without changing public API, behavior, or visuals." },
    { label: 'li', content: "780bed3: Smoothly transition the <code>&lt;web-ui-segmented></code> indicator width around its center in pure CSS when dragging across unequal-width triggers, avoiding abrupt width jumps while keeping pointer tracking lag-free." },
    { label: 'li', content: "1ebf19d: Support <code>--wui-button-focus-ring-offset</code> on <code>web-ui-button</code> and set it to <code>0px</code> inside <code>web-ui-button-group</code> so focus rings stay inside the inter-button gap without overlapping neighbors." },
    { label: 'li', content: "b736222: Inherit <code>flex-wrap</code> inside <code>web-ui-checkbox-group</code> Shadow DOM so horizontal checkbox groups wrap cleanly instead of clipping horizontally." },
    { label: 'li', content: "08e8436: Switch internal <code>@greypan/icons</code> imports to per-set subpath imports (<code>@greypan/icons/&lt;set></code>) and update <code>webUiCodeSplittingGroups</code> and <code>webUiOptimizeDeps</code> accordingly." },
    { label: 'li', content: "555ff6d: Inline the two built-in icons used by <code>web-ui-layout</code> (<code>iconmind:sidebar-outline-regular</code>) and <code>web-ui-empty</code> (<code>andrsrxn:inbox</code>) as module-private <code>IconifyIcon</code> constants (MIT licensed) and remove <code>@greypan/web-ui > @greypan/icons/iconmind</code> and <code>@greypan/web-ui > @greypan/icons/andrsrxn</code> from <code>webUiOptimizeDeps</code>. Public API is unchanged. Update icon docs and READMEs to recommend per-set imports and <code>@greypan/icons/vite</code>." },
    { label: 'li', content: "e3c86fe: Guard <code>import.meta.env.DEV</code> checks and imperative <code>toast</code> creation (<code>createToast</code>) against DOM-less Node.js / SSR environments so importing the root entry, component subpaths, icons, and Vite entry or invoking <code>toast</code> during SSR no longer throws." },
    { label: 'li', content: "4419053: Add top-level <code>types</code> field and generate and publish <code>custom-elements.json</code> (Custom Elements Manifest) during build." },
    { label: 'li', content: "fe8800f: Upgrade <code>@floating-ui/dom</code> to <code>^1.8.1</code> and register side-effect-only Lit <code>ReactiveController</code> instances in component constructors for <code>oxlint@1.99.0</code> compatibility." },
    { label: 'li', content: "Updated dependencies [a07d4de]" },
    { label: 'li', content: "Updated dependencies [9cfffed]" },
    { label: 'li', content: "Updated dependencies [6072960]" },
    { label: 'li', content: "Updated dependencies [e5b6239]" },
    { label: 'li', content: "Updated dependencies [e3c86fe]" },
    { label: 'li', content: "Updated dependencies [9200526]" },
    { label: 'li', content: "Updated dependencies [9200526]" },
    { label: 'li', content: "Updated dependencies [1ebf19d]" },
    { label: 'li', content: "Updated dependencies [d9af25b]" },
    { label: 'li', content: "Updated dependencies [a6fc6dc]" },
    { label: 'li', content: "Updated dependencies [08e8436]" },
    { label: 'li', content: "Updated dependencies [7510f77]" },
    { label: 'li', content: "Updated dependencies [cbf053a]" },
    { label: 'li', content: "Updated dependencies [555ff6d]" },
    { label: 'li', content: "Updated dependencies [a07d4de]" },
    { label: 'li', content: "Updated dependencies [9cfffed]" },
    { label: 'li', content: "Updated dependencies [4419053]" },
    { label: 'li', content: "Updated dependencies [4419053]" },
    { label: 'li', content: "Updated dependencies [4419053]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [fb835bf]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@5.0.0" },
        { label: 'li', content: "@greypan/js-kit@6.0.0" },
        { label: 'li', content: "@greypan/icons@0.2.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-12', content: "18.0.0" },
  { label: 'h3', id: 'section-13', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b70bd56: Remove the non-component <code>bindExpandingField</code> helper (both the root export and the <code>@greypan/web-ui/expanding-field</code> subpath) and the <code>navigatePopoverLinks</code> helper export from <code>@greypan/web-ui/components/popover</code>." }
    ]
  },
  { label: 'h3', id: 'section-14', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "7d93f9b: Add the <code>pepicons-pop:hash-circle</code> generated icon export (<code>pepiconsPopHashCircle</code>)." },
    { label: 'li', content: "Updated dependencies [b70bd56]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [b70bd56]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@4.2.0" },
        { label: 'li', content: "@greypan/js-kit@5.2.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-15', content: "17.3.0" },
  { label: 'h3', id: 'section-16', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "1a422be: Add native <code>action</code> button support (<code>ToastAction</code>) and focus-within auto-close pause to <code>web-ui-toast</code> and the imperative <code>toast()</code> API." }
    ]
  },
  { label: 'h3', id: 'section-17', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "ef0ae55: Consume stale pending user open-change state in <code>web-ui-collapse</code> when a controlled <code>open</code> update reverts within the same update cycle, preventing rapid accordion clicks from leaking duplicate <code>open-change</code> events or desyncing open state." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "10042b7: Fix accessibility defects across <code>web-ui-popover</code>, <code>web-ui-avatar</code>, and <code>web-ui-middle-ellipsis</code>:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "<code>web-ui-popover</code>: add <code>aria-label</code> and <code>aria-labelledby</code> (taking precedence over <code>aria-label</code>, with cross-shadow IDREF resolution and built-in localized fallback) for the dialog panel, sync dynamic updates in portal mode, and stop writing dangling cross-shadow <code>aria-controls</code> on the light DOM trigger." },
        { label: 'li', content: "<code>web-ui-avatar</code>: set <code>alt=\"\"</code> on the inner <code>&lt;img></code> because the outer <code>.avatar-inner</code> wrapper already exposes <code>role=\"img\"</code> and <code>aria-label</code>." },
        { label: 'li', content: "<code>web-ui-middle-ellipsis</code>: mark the off-screen <code>.measure</code> helper span <code>aria-hidden=\"true\"</code>." }
        ]
      }
      ]
    },
    { label: 'li', content: "7ba0db2: Export <code>lucide:hash</code> (<code>lucideHash</code>) icon from <code>@greypan/web-ui/icons</code>." },
    { label: 'li', content: "e609839: Align toast action button spacing evenly (<code>8px</code> top/right/bottom) by removing extra right padding when a close button is present, and increase <code>.toast-action-btn</code> horizontal padding to <code>12px</code>." }
    ]
  },
  { label: 'h2', id: 'section-18', content: "17.2.0" },
  { label: 'h3', id: 'section-19', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "576311c: Improve mobile and iOS Safari compatibility across interactive components and overlays:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Add <code>--wui-safe-area-top</code>, <code>--wui-safe-area-bottom</code>, <code>--wui-safe-area-left</code>, and <code>--wui-safe-area-right</code> theme tokens (defaulting to <code>env(safe-area-inset-*, 0px)</code>) with a <code>0px</code> override escape hatch, applied to <code>drawer</code> (non-headless), <code>image-preview</code>, <code>dialog</code>, <code>toast</code>, <code>back-top</code> (window mode), <code>context-menu</code>, and viewport-clamped dropdowns/selects." },
        { label: 'li', content: "Remove default iOS tap highlight and long-press callouts on interactive controls, normalize <code>touch-action: manipulation</code> on tap targets, gate hover-only styles with <code>@media (hover: hover) and (pointer: fine)</code>, and expand coarse-pointer hit areas on small controls." },
        { label: 'li', content: "Prevent iOS focus auto-zoom on <code>input</code>, <code>input-number</code>, <code>textarea</code>, <code>select</code>, <code>multi-select</code>, <code>combobox</code>, <code>autocomplete</code>, and <code>editable-text</code> under <code>@media (pointer: coarse)</code>, add <code>inputmode=\"decimal\"</code> to <code>input-number</code>, and add IME composition guards (<code>isComposing</code> / <code>keyCode === 229</code>) in <code>autocomplete</code>, <code>editable-text</code>, and <code>select</code>." },
        { label: 'li', content: "Improve touch and mobile viewport interactions: touch outside-tap dismissal on <code>popover</code> and <code>dropdown</code>, ignoring touch hover-pause on <code>toast</code>, scroll-cancels-long-press and CSS-resolved safe-area probe in <code>context-menu</code>, single-finger touch double-tap zoom and local iOS <code>gesture*</code> interception in <code>image-preview</code>, and <code>visualViewport</code>-aware overlay repositioning and available-height clamping (<code>100dvh</code> + <code>--wui-internal-overlay-available-height</code>)." }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-20', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9ad6f4d: Add an initial-only <code>web-ui-components</code> group (priority <code>15</code>, <code>minShareCount: 2</code>, <code>includeDependenciesRecursively: false</code>) to <code>webUiCodeSplittingGroups()</code> in <code>@greypan/web-ui/vite</code> to consolidate shared component chunks in Vite 8+ (Rolldown) builds without pulling lazy route modules into the initial bundle, and migrate README image URLs to <code>cdn.greypan.com</code>." },
    { label: 'li', content: "c60999e: Fix modal dialog and drawer portal detection for nested shadow overlays such as token <code>+N</code> popovers, remove non-link <code>cursor: pointer</code> on token controls while preserving <code>not-allowed</code> in disabled states, prevent token label descender clipping, and collapse older selected tokens into a left-side <code>+N</code> badge so newly selected tokens remain visible adjacent to the input." }
    ]
  },
  { label: 'h2', id: 'section-21', content: "17.1.1" },
  { label: 'h3', id: 'section-22', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "ff7a0cc: Delegate host <code>tabindex</code> attribute to the internal native <code>&lt;button></code> in <code>&lt;web-ui-button></code>." },
    { label: 'li', content: "1198c8c: Stop dropdown root and submenu overlay positioning updates when closing begins so panels stay anchored during exit transitions instead of jumping when the trigger shifts or hides." },
    { label: 'li', content: "8c88ca6: Move coarse-pointer <code>--wui-control-size: 40px</code> into <code>@greypan/web-ui</code> theme, align <code>image-preview</code> and <code>layout</code> with <code>--wui-control-size</code>, and fix <code>web-ui-combobox</code> Lit <code>change-in-update</code> warning on initial mount." },
    { label: 'li', content: "3005aad: Add the <code>uixHashtagPlus</code>, <code>uixHashtagSearch</code>, and <code>uixSharpTrendingHashtag</code> icon exports backed by <code>@iconify-json/uix</code> and <code>@iconify-json/uix-sharp</code>." },
    { label: 'li', content: "1f03fac: Unify focus rings for <code>web-ui-multi-select</code> and <code>web-ui-combobox</code>, allow <code>+N</code> overflow popover while dropdown is open with dual-overlay harmony, improve keyboard and mobile touch interactions, and align Chinese demo H1 headings." }
    ]
  },
  { label: 'h2', id: 'section-23', content: "17.1.0" },
  { label: 'h3', id: 'section-24', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "4596b43: Add <code>&lt;web-ui-multi-select></code> and <code>&lt;web-ui-combobox></code> multi-select token components with single-line <code>+N</code> overflow popovers, keyboard token navigation and two-step Backspace deletion, ARIA 1.2 live announcements, customizable <code>--wui-token-*</code> CSS custom properties, and exported <code>TokenSelectionAriaLabelKey</code> / <code>TokenSelectionAriaLabels</code> types. Also set accent <code>caret-color</code> by default with customizable <code>--wui-color-caret</code> CSS token across <code>input</code>, <code>autocomplete</code>, <code>textarea</code>, <code>combobox</code>, and <code>editable-text</code>." }
    ]
  },
  { label: 'h3', id: 'section-25', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "955736c: Complete chrome <code>user-select: none</code> / <code>-webkit-touch-callout: none</code> rules on <code>back-top</code>, <code>button-group</code>, <code>input-number</code> steppers, <code>progress</code>, <code>progress-circle</code>, <code>spinner</code>, and <code>checkbox</code>/<code>radio</code>, and explicitly preserve <code>user-select: text</code> on <code>input</code> and <code>input-number</code> fields inside <code>.wui-no-select</code> containers." },
    { label: 'li', content: "a882436: Export <code>cooliconsHash</code> (<code>coolicons:hash</code>) icon from <code>@greypan/web-ui/icons</code>." },
    { label: 'li', content: "8ad9abf: Set accent <code>caret-color</code> by default with customizable <code>--wui-color-caret</code> CSS token on <code>&lt;web-ui-input-number></code>." }
    ]
  },
  { label: 'h2', id: 'section-26', content: "17.0.0" },
  { label: 'h3', id: 'section-27', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "b0142f4: Make <code>header-glow</code> on <code>&lt;web-ui-layout></code> transparent at rest (<code>opacity: 0</code>) by default and fade in smoothly as content scrolls underneath <code>&lt;header></code> (over the first <code>16px</code> of overlap), preventing top-row content washout while staying reactive to dynamic <code>slot=\"banner\"</code> and header height changes." },
      { label: 'p', content: "Migration: if you rely on <code>header-glow</code> staying visible at rest at the top of the page, set <code>--wui-glow-opacity: 1</code> on <code>&lt;web-ui-layout></code> or an ancestor." }
      ]
    },
    {
      label: 'li',
      children: [
      { label: 'p', content: "c7fd174: Polish component visual craft and defaults:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Apply <code>.wui-glass</code> styling to unchecked <code>&lt;web-ui-checkbox></code> and <code>&lt;web-ui-radio></code> indicators while keeping checked states solid accent." },
        { label: 'li', content: "Add <code>show-timestamp</code> / <code>showTimestamp</code> option on <code>&lt;web-ui-toast></code> and <code>toast()</code> (hidden by default) and reduce the close button size to <code>20px</code>." },
        { label: 'li', content: "Add inline spacing between <code>&lt;web-ui-spinner></code> and its description text." },
        { label: 'li', content: "Increase default <code>--wui-popover-padding</code> to <code>12px 16px</code>." },
        { label: 'li', content: "Add deterministic soft pastel tints and refined typography to <code>&lt;web-ui-avatar></code> initials fallbacks with WCAG AA contrast across light and dark appearances." },
        { label: 'li', content: "Introduce <code>--wui-input-number-width</code> (<code>160px</code>) for <code>&lt;web-ui-input-number></code> instead of sharing <code>--wui-input-width</code> (<code>200px</code>)." }
        ]
      },
      { label: 'p', content: "Migration: Replace <code>--wui-input-width</code> overrides targeting <code>&lt;web-ui-input-number></code> with <code>--wui-input-number-width</code>." }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-28', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a86bd3a: feat(glow): add <code>--wui-glow-opacity</code> CSS custom property to control <code>.wui-glow</code> opacity" },
    { label: 'li', content: "3d1c70a: Replace the native <code>&lt;textarea></code> resize grip in <code>web-ui-textarea</code> with a custom bottom-right <code>pajamas:resize</code> handle driven by Pointer Events, anchored to the container corner regardless of <code>suffix</code>/<code>clearable</code>, rendered in a lighter color across states, and usable in <code>disabled</code> and <code>readonly</code> modes. Add the <code>no-resizable</code> boolean property to hide the handle and disable manual vertical resizing, and scope <code>max-height</code> to <code>autosize</code> mode while clamping manual shrinking to the current <code>rows</code> natural height." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "61217be: Polish visual details across Badge, ButtonGroup, Checkbox, Empty, ImagePreview, and ProgressCircle:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "<strong>ImagePreview</strong>: Switch the full-viewport backdrop to a theme-following translucent surface with frosted blur (<code>--wui-image-preview-backdrop-blur</code>, default <code>18px</code>), align the counter height with the close button, and add a subtle vertical divider before the zoom reset control in the toolbar." },
        { label: 'li', content: "<strong>Badge</strong>: Replace the 1px border with a 2px <code>box-shadow</code> cutout ring and tuck default corner offsets inward for count and dot badges." },
        { label: 'li', content: "<strong>ButtonGroup</strong>: Shorten the default divider length (<code>--wui-button-group-divider-length</code>) from <code>20px</code> to <code>14px</code>." },
        { label: 'li', content: "<strong>Checkbox</strong>: Enlarge the default check icon canvas by <code>2px</code> (<code>--wui-selection-control-size + 2px</code>) while keeping the checkmark centered and stroke-drawing animation intact." },
        { label: 'li', content: "<strong>Empty</strong>: Increase the default icon size (<code>--wui-empty-icon-size</code>) from <code>40px</code> to <code>48px</code>." },
        { label: 'li', content: "<strong>ProgressCircle</strong>: Refine the <code>pie</code> variant to an outer thin ring with an inset filled sector and clear breathing gap." }
        ]
      }
      ]
    },
    {
      label: 'li',
      children: [
      { label: 'p', content: "511d2a9: Improve accessibility and forced-colors support across <code>web-ui-checkbox-group</code>, <code>web-ui-image-preview</code>, <code>web-ui-layout</code>, <code>web-ui-switch</code>, and <code>web-ui-slider</code>:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Sync <code>role=\"group\"</code> and <code>aria-disabled</code> on <code>&lt;web-ui-checkbox-group></code> (including form-associated disabled state) and add reflected <code>aria-label</code> and <code>aria-labelledby</code> attributes." },
        { label: 'li', content: "Add <code>imagePreview</code> to <code>ImagePreviewAriaLabels</code> for the modal dialog accessible name and trap Tab focus within the open <code>imagePreview()</code> dialog." },
        { label: 'li', content: "Add <code>@media (forced-colors: active)</code> keyboard focus indicators using system <code>Highlight</code> outlines for <code>&lt;web-ui-layout></code> sidebar resize handles, <code>&lt;web-ui-switch></code>, and <code>&lt;web-ui-slider></code>." }
        ]
      }
      ]
    },
    { label: 'li', content: "e88dc91: Restore the translucent glass surface on unselected checkbox and radio indicators, and support <code>--wui-button-cursor</code> on button elements." },
    { label: 'li', content: "bcf0006: Add the <code>--wui-progress-circle-font-size</code> CSS custom property for <code>&lt;web-ui-progress-circle></code> value and default slot typography, and increase the default ring stroke width from <code>8</code> to <code>12</code>." },
    { label: 'li', content: "e32bf46: feat(web-ui): add <code>&lt;web-ui-progress-circle></code> component supporting <code>ring</code> and <code>pie</code> variants and extract shared internal progress controller" }
    ]
  },
  { label: 'h3', id: 'section-29', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "dcd1f8e: Suppress pointer-triggered focus rings across nested Shadow DOM boundaries when opening modal <code>dialog</code> and <code>drawer</code> components via pointer input, while preserving <code>:focus-visible</code> indicators for keyboard open and navigation." },
    { label: 'li', content: "200661b: Refine dark mode text tokens (<code>#dcdce0</code> / <code>#98989f</code>), align <code>segmented</code> <code>inset</code> track glass surface, and adjust <code>image-preview</code> toolbar button variants." },
    { label: 'li', content: "67445ec: Export <code>lucideGalleryHorizontalEnd</code> (<code>lucide:gallery-horizontal-end</code>) and <code>lucidePalette</code> (<code>lucide:palette</code>) icons from <code>@greypan/web-ui/icons</code>." },
    { label: 'li', content: "f87abec: Disable JavaScript and declaration sourcemaps during CI publish builds to reduce published package size and avoid dangling source map references." },
    { label: 'li', content: "eeed6c6: Refine dark mode surface elevation tokens across page, sidebar, overlay, card, and menu layers, align <code>segmented</code> <code>inset</code> track fill with <code>--wui-color-surface-glass</code>, preserve <code>--wui-color-surface-control</code> contrast on unchecked <code>checkbox</code> and <code>radio</code> indicators without double-dimming disabled labels, and remove redundant glass ring borders on <code>toast</code>." },
    { label: 'li', content: "af1ab02: Add the <code>octiconMarkGithub24</code> icon export and restructure component documentation to put interactive samples first with caller-facing FAQ sections." },
    { label: 'li', content: "b7db111: Add a readable contrast backing for centered values in pie <code>web-ui-progress-circle</code> (including <code>forced-colors</code> mode) and refresh the built-in <code>aria-label</code> when document language changes at runtime." },
    { label: 'li', content: "Updated dependencies [f87abec]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [f87abec]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@4.1.1" },
        { label: 'li', content: "@greypan/js-kit@5.1.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-30', content: "16.6.0" },
  { label: 'h3', id: 'section-31', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "aaa0ae8: Add desktop <code>sidebar-overlay</code> support to <code>web-ui-layout</code> so the sidebar can float over full-bleed content with automatic <code>header</code> / <code>footer</code> offset and a read-only <code>--wui-layout-sidebar-inset</code> CSS custom property, and add <code>lucideSunMoon</code> (<code>lucide:sun-moon</code>) and <code>lucideGraphStar</code> (<code>lucide:graph-star</code>) icon exports." },
    { label: 'li', content: "a670267: Export <code>./package.json</code> subpath, declare semver <code>lit</code> peer dependency (<code>^3.0.0</code>), switch internal dependencies to caret ranges (<code>workspace:^</code>), drop <code>./src/**</code> entries from <code>sideEffects</code>, include the MIT <code>LICENSE</code> file in published tarballs, and document utility classes, <code>./icons</code>, <code>./expanding-field</code>, and <code>iOS >= 16.4</code> support in READMEs." }
    ]
  },
  { label: 'h3', id: 'section-32', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d7a2a9d: Add built-in <code>lucideThumbsUp</code> (<code>lucide:thumbs-up</code>) icon export." },
    { label: 'li', content: "42e2af0: Fix a horizontal band seam on rounded <code>&lt;web-ui-collapse peek></code> overlays in macOS Chromium by keeping <code>.wui-collapse-inner</code> at <code>overflow: visible</code> in peek mode so <code>.wui-collapse-mask</code> handles clipping without breaking <code>backdrop-filter</code> <code>mask-image</code> compositing." },
    { label: 'li', content: "42e2af0: Allow <code>web-ui-dropdown</code>'s internal trigger wrapper to stretch to the host width when the host is sized or expanded inside flex or grid layouts." },
    { label: 'li', content: "Updated dependencies [a670267]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [a670267]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@4.1.0" },
        { label: 'li', content: "@greypan/js-kit@5.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-33', content: "16.5.0" },
  { label: 'h3', id: 'section-34', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b12ea6b: Add <code>no-escape-close</code> to <code>&lt;web-ui-drawer></code>. When set, Escape and the native <code>cancel</code> request no longer close the drawer, and the key press still stays with the drawer instead of reaching overlays underneath. Backdrop clicks, the close button, and drag-to-close keep working. Turning the attribute off at runtime brings Escape closing back right away." }
    ]
  },
  { label: 'h3', id: 'section-35', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f19aa91: Fix <code>web-ui-collapse</code> peek expansion freezing and teleporting by measuring <code>.wui-collapse-mask</code> scroll dimensions instead of the clamped inner container, skip no-op peek transitions when content fits within <code>peek</code>, inherit host <code>border-radius</code> down to internal clip/glow layers so collapsed peek corners do not bleed square edges, raise <code>.wui-glass::before</code> to <code>z-index: 1</code> so inner <code>backdrop-filter</code> layers do not blur the outer glass ring, and expose <code>data-wui-transitioning</code> on the host while a collapse transition is running." },
    { label: 'li', content: "4ec6b6c: Skip no-op peek collapse transitions when content is shorter than <code>peek</code> so <code>web-ui-collapse</code> settles immediately without toggling <code>data-wui-transitioning</code>." },
    { label: 'li', content: "d0554cf: Move dual-stage progressive blur feathering into the shared <code>.wui-glow</code> utility class across radial and all four directional modifiers, and reuse it directly in <code>web-ui-layout</code> and <code>web-ui-collapse</code> without extra DOM or custom mask overrides." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "46a7ce7: Tune light-mode sidebar, secondary, and state-layer surface tokens while preserving dark-mode hover/active weights, add semantic <code>--wui-color-surface-secondary-hover/active</code> tokens, and forward <code>--wui-overlay-min-width</code> to menu portals." },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Use <code>display: inline-flex</code> on <code>&lt;web-ui-dropdown></code> host and <code>.dropdown-trigger</code> so trigger buttons align vertically with sibling controls." }
        ]
      }
      ]
    },
    { label: 'li', content: "a5b073c: Add <code>WebUiCSSProperties</code> to <code>@greypan/web-ui/types/react</code> so <code>--wui-*</code> CSS custom properties are accepted on custom element <code>style</code> props while preserving standard <code>React.CSSProperties</code> assignability, and standardize internal browser timer handles in <code>web-ui-segmented</code> and <code>web-ui-spinner</code> to <code>window.setTimeout</code> / <code>window.clearTimeout</code> with <code>number</code> IDs." },
    { label: 'li', content: "462baa5: Fix menu-session <code>pendingEnsureVisible</code> reset, reactive updates for dropdown/slider setters, textarea autosize remount and <code>aria-labelledby</code>/<code>data-form-disabled</code> handling, and image-preview modal close settlement." },
    { label: 'li', content: "52c3b69: Consolidate shared internal modules to remove duplication: move <code>clusterEnds</code> to <code>shared/text</code>, merge overlay property helpers into <code>shared/overlay/overlay-props</code>, introduce a box-partitioned shared <code>ResizeObserver</code> pool and migrate six size observers, clean up <code>toast</code> modal-layer lifecycle tracking, split <code>layout</code> sidebar resizing into a sibling module, and extract <code>getLayoutScale</code> and <code>isPointInRect</code> into <code>shared/gesture/physics</code>." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [e057c53]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.0.0" },
        { label: 'li', content: "@greypan/browser-kit@4.0.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-36', content: "16.4.1" },
  { label: 'h3', id: 'section-37', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "bfb12c0: Restore the <code>wui-glow</code> solid gradient layer on collapse overlays and soften <code>web-ui-layout</code> <code>header-glow</code> edge blending." },
    { label: 'li', content: "b8dd477: Complete npm package metadata (<code>keywords</code>, <code>homepage</code>, <code>bugs</code>, <code>author</code>, and <code>repository.directory</code>) to improve discoverability on npm." },
    { label: 'li', content: "fe7cc14: Consolidate form association into a single <code>FormAssociationController</code> backed by a module-private <code>WeakMap</code>, add <code>setFieldVariant</code> and <code>LabelledbyController</code>, remove redundant <code>sync()</code> calls in <code>radio-group</code> and <code>segmented</code>, and extract <code>radio-group</code>'s availability observer into a sibling module." },
    { label: 'li', content: "6b4f679: Fold native dialog presence management into <code>modal-dialog</code>, guard <code>drawer</code> against bubbled child <code>cancel</code> events, deepen <code>defineAnchoredPanel</code> to own portal references, keep-alive listeners, and cancellable position updates, remove redundant <code>openValue</code> from <code>combobox-session</code>, and inline single-adapter wrappers in <code>menu-session</code>." },
    { label: 'li', content: "Updated dependencies [b8dd477]" },
    { label: 'li', content: "Updated dependencies [f113d53]" },
    { label: 'li', content: "Updated dependencies [8c4d1cf]" },
    { label: 'li', content: "Updated dependencies [b8dd477]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [f113d53]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@4.0.0" },
        { label: 'li', content: "@greypan/js-kit@4.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-38', content: "16.4.0" },
  { label: 'h3', id: 'section-39', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0a4a2d7: Promote <code>--wui-checkbox-radius</code> (default <code>6px</code>) to a public CSS custom property on <code>&lt;web-ui-checkbox></code> so callers can customize indicator corner radius without relying on internal tokens." },
    { label: 'li', content: "6f9b1d2: Raise default overlay menu max-height to 280px, expose menu/dropdown/context-menu max-height CSS custom properties (<code>--wui-menu-max-height</code>, <code>--wui-dropdown-max-height</code>, <code>--wui-context-menu-max-height</code>), and add <code>--wui-segmented-trigger-color-checked</code> for customizing checked segmented trigger text color." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "ab70269: - Export <code>webUiCodeSplittingGroups()</code> and <code>WebUiCodeSplittingGroup</code> from <code>@greypan/web-ui/vite</code> to merge initial-entry Lit runtime, icon, and shared chunks in Vite 8+ (Rolldown) builds without pulling lazy route modules into the initial bundle." },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Export <code>navigatePopoverLinks</code> directly from <code>@greypan/web-ui/components/popover</code> so on-demand consumers can import it without pulling the root barrel." },
        { label: 'li', content: "Support single-line placeholder ellipsis on <code>web-ui-input</code>, <code>web-ui-textarea</code>, and <code>web-ui-input-number</code>, unify the default overlay scroll <code>max-height</code> to <code>240px</code> across <code>web-ui-select</code>, <code>web-ui-autocomplete</code>, <code>web-ui-dropdown</code>, and <code>web-ui-context-menu</code>, refine default panel shadows, and add <code>loading=\"lazy\"</code> and <code>decoding=\"async\"</code> to <code>web-ui-avatar</code> images." }
        ]
      }
      ]
    },
    { label: 'li', content: "a77ff08: Expose public CSS custom properties <code>--wui-glass-shadow</code>, <code>--wui-glow-inset</code>, <code>--wui-glow-direction</code>, and <code>--wui-textarea-padding</code>, replacing internal <code>--wui-internal-*</code> references for <code>.wui-glass</code> and <code>.wui-glow</code>, and ensure default <code>&lt;web-ui-button></code> without an explicit <code>variant</code> attribute receives the default <code>glass</code> button color and hover/active tokens." }
    ]
  },
  { label: 'h3', id: 'section-40', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d75605e: Add Iconify icon exports for <code>thesvg-color:vue</code>, <code>catppuccin:typescript-react</code>, and <code>gg:size</code>." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "c271d9e: Polish visual contrast, focus feedback, reduced-motion consistency, and tabular digit alignment across <code>@greypan/web-ui</code>:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Adjust light <code>--wui-color-focus-ring</code> baseline from 40% to 55% accent opacity (synced across component fallbacks), dark <code>--wui-color-text-secondary</code> to <code>#a6a6ac</code>, and <code>--wui-color-text-placeholder</code> to <code>#828288</code> (light) / <code>#84848c</code> (dark)." },
        { label: 'li', content: "Unify <code>overlay-motion.css</code> reduced-motion behavior to follow <code>--wui-duration-float-enter</code> / <code>--wui-duration-float-exit</code> (<code>0ms</code> fallback) and <code>--wui-scale-enter</code> (<code>1</code> fallback)." },
        { label: 'li', content: "Render a keyboard focus ring on <code>web-ui-editable-text</code> when focus returns to the non-editing host, with mutually exclusive <code>Highlight</code> outlines in <code>forced-colors</code> mode." },
        { label: 'li', content: "Add <code>font-variant-numeric: tabular-nums</code> to <code>web-ui-input-number</code> and <code>web-ui-badge</code>, deepen clear-button hover/keyboard-focus feedback on <code>web-ui-input</code> and <code>web-ui-textarea</code>, and deduplicate <code>web-ui-slider</code> pressed/dragging thumb rules." }
        ]
      }
      ]
    },
    { label: 'li', content: "93399e7: Lighten <code>.wui-glow</code> default color-veil stops so <code>header-glow</code> and other <code>.wui-glow</code> surfaces remain visibly translucent and frosted over scrolled content instead of washing out behind a near-opaque page-color scrim." },
    { label: 'li', content: "f35fb38: Add new Iconify icons (<code>lucide:gallery-vertical-end</code>, <code>vadivam:galaxy</code>, <code>vadivam:image</code>, <code>vadivam:image-off</code>, <code>withicons:shapes</code>, <code>coolicons:circle-pause</code>, <code>coolicons:circle-play-sharp</code>, <code>skill-icons:react-dark</code>, and <code>vscode-icons</code> brand icons) to <code>@greypan/web-ui</code>." },
    { label: 'li', content: "b5140b5: Export <code>andrsrxnTextReplace</code>, <code>akarIconsPause</code>, <code>akarIconsPlay</code>, and <code>biViewList</code> icons from <code>@greypan/web-ui</code>." },
    { label: 'li', content: "2e7b4ab: Align menu items (<code>option</code> and <code>dropdown-item</code>) to default to <code>--wui-control-size</code> (<code>36px</code>) with concentric overlay panel corners (<code>--wui-radius-menu: 22px</code>), forward <code>--wui-control-size</code> into menu and combobox portals, decouple <code>textarea</code> border radius from <code>--wui-radius-menu</code>, bind <code>toast</code> <code>min-height</code> to <code>--wui-control-size</code>, and align <code>segmented</code> indicator glass corner radius to its inset height." }
    ]
  },
  { label: 'h2', id: 'section-41', content: "16.3.0" },
  { label: 'h3', id: 'section-42', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "28d6be2: Add the <code>bindExpandingField</code> DOM primitive (with <code>ExpandingFieldBinding</code> and <code>ExpandingFieldHandle</code> types) for managing focus, outside-click, sibling-control click, and Escape-key dismissal on expandable toolbar fields. Exported from both the root entrypoint (<code>@greypan/web-ui</code>) and the side-effect-free <code>@greypan/web-ui/expanding-field</code> subpath." },
    { label: 'li', content: "e2a4422: Upgrade <code>.wui-glow</code> to a general-purpose seamless edge-blending utility with center-outward radial diffusion by default and directional modifier classes (<code>.wui-glow-bottom</code>, <code>.wui-glow-top</code>, <code>.wui-glow-left</code>, <code>.wui-glow-right</code>), unify <code>web-ui-layout</code> <code>header-glow</code> onto single-layer <code>.wui-glow.wui-glow-bottom</code> without extra DOM spans, and update the default <code>.wui-glass</code> and <code>web-ui-collapse</code> peek-edge backdrop blur from <code>4px</code> to <code>8px</code>." }
    ]
  },
  { label: 'h3', id: 'section-43', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0eb595f: Refresh generated Iconify icons (<code>andrsrxn-inbox</code>, <code>lucide-circle-question-mark</code>, <code>lucide-clipboard-paste</code>, <code>lucide-link</code>) from updated <code>@iconify-json/*</code> catalogs and replace the bare <code>offsetWidth</code> layout flush in <code>commit-layout.ts</code> with <code>getBoundingClientRect()</code> for <code>oxlint@1.96</code> compliance." }
    ]
  },
  { label: 'h2', id: 'section-44', content: "16.2.2" },
  { label: 'h3', id: 'section-45', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "7827f82: Upgrade <code>web-ui-layout</code> <code>header-glow</code> to a 3-layer progressive blur with eased gradient veil (8px default core blur) and add <code>coolicons:box</code> and <code>keyline-icons:filter</code> icons." }
    ]
  },
  { label: 'h2', id: 'section-46', content: "16.2.1" },
  { label: 'h3', id: 'section-47', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "aa84fe0: Preserve native <code>scrollbar-width: auto</code> on Apple platforms (macOS, iOS, iPadOS) inside <code>.wui-scroll</code> containers while automatically syncing <code>--wui-scrollbar-width: thin</code> on <code>document.documentElement</code> for Windows and Linux desktops." }
    ]
  },
  { label: 'h2', id: 'section-48', content: "16.2.0" },
  { label: 'h3', id: 'section-49', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a4322ae: Add single-axis padding CSS tokens for <code>web-ui-dialog</code> and <code>web-ui-drawer</code>, auto-select the sole matching option on Enter in <code>web-ui-autocomplete</code> when custom values are disabled, fix <code>web-ui-context-menu</code> and submenu positioning under <code>page-shift</code>, deepen secondary surface tokens, and update <code>web-ui-layout</code> sidebar toggle icon and accent styling." }
    ]
  },
  { label: 'h2', id: 'section-50', content: "16.1.0" },
  { label: 'h3', id: 'section-51', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "290ef20: Add Material Symbols motion-photos icons used by the demo global motion selector." },
    { label: 'li', content: "6c89185: Add the <code>align</code> property (<code>'left' | 'center' | 'right'</code>) and <code>SelectAlign</code> type to <code>&lt;web-ui-select></code> to support left, center, and right horizontal alignment of trigger content." }
    ]
  },
  { label: 'h3', id: 'section-52', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "6564ba1: Improve danger button text contrast across light and dark appearances, remove redundant ARIA attributes from the non-focusable popover trigger wrapper, and expose live pixel-clamped <code>aria-valuemin</code>/<code>aria-valuemax</code>/<code>aria-valuenow</code> attributes on the layout sidebar resize handle." },
    { label: 'li', content: "defe50c: Bind <code>ariaDialogLabel</code> as a property on the internal mobile drawer inside <code>web-ui-layout</code> so the non-standard <code>aria-dialog-label</code> attribute is not left on the host element." },
    { label: 'li', content: "f1ee2a4: Scope <code>&lt;web-ui-select></code> <code>align</code> styling exclusively to the default trigger so that custom trigger slots, dropdown overlays, and <code>&lt;web-ui-option></code> items ignore <code>align</code> and preserve standard alignment." },
    { label: 'li', content: "f995ab5: Add forced-colors fallbacks so controls, overlays, and the glass ring stay distinguishable in Windows high-contrast mode: checked and active states use Highlight/HighlightText, panels and inputs keep a visible ButtonText outline, and slider/switch thumbs use Canvas." },
    { label: 'li', content: "21fee83: Render the <code>web-ui-layout</code> sidebar toggle with the <code>codex:sidebar</code> icon in both the desktop collapse button and the mobile header toggle, replacing <code>ic:round-menu-open</code> and <code>radix-icons:panel-left-minimized</code>. The icon is pinned to 18px because its 24 canvas keeps a ~5px inset, so the default 16px reads one step smaller than a full-bleed icon of the same size. The collapse state no longer mirrors the glyph horizontally: the panel shape carries no direction, and a mirrored divider reads as a right-hand sidebar." },
    { label: 'li', content: "34fd791: Align the button palette with the macOS reference. The light accent becomes <code>#0088fe</code>, and the tinted <code>danger</code> button now takes its label from the new <code>--wui-color-danger-tint</code> token with a <code>#f8c9c9</code> surface in light mode and <code>#673331</code> in dark mode. The tint can no longer be mixed out of <code>--wui-color-danger</code>, which stays reserved for the solid danger fill, and the danger label deliberately sits near 2.8:1 against its own surface to match Apple's destructive button. A <code>danger</code> button inside a button group loses that tinted surface, so its label is mixed toward <code>--wui-color-text</code> instead and stays at AA - which means a grouped danger button no longer renders in the same red as a standalone one." },
    { label: 'li', content: "1472ac2: Keep toast containers within the dynamic viewport on mobile browsers that support <code>dvh</code>." }
    ]
  },
  { label: 'h2', id: 'section-53', content: "16.0.0" },
  { label: 'h3', id: 'section-54', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "daa3121: Unify disabled auto-close behavior across <code>web-ui-select</code> and <code>web-ui-autocomplete</code>: disabling an open combobox via either the <code>disabled</code> property/attribute or an ancestor <code>&lt;fieldset disabled></code> (<code>formDisabledCallback</code>) now automatically closes the dropdown, dispatches <code>open-change</code> (<code>{ open: false }</code>), cancels pending open triggers, restores portal content, and releases scroll lock. Previously, <code>web-ui-select</code> kept its dropdown open and swallowed <code>Escape</code> when disabled while open; <code>web-ui-autocomplete</code> continues to keep its panel open and swallow <code>Escape</code> when <code>readonly</code> is toggled while open." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "b28190e: Unify surface <code>variant</code> (<code>'glass' | 'secondary' | 'ghost'</code>, default <code>'glass'</code>) across <code>web-ui-input</code>, <code>web-ui-textarea</code>, <code>web-ui-autocomplete</code>, <code>web-ui-select</code>, and <code>web-ui-input-number</code>, replacing <code>borderless</code> and splitting <code>web-ui-select</code>'s icon mode into a boolean <code>icon</code> attribute, and exposing <code>--wui-select-bg</code>, <code>--wui-select-bg-hover</code>, and <code>--wui-select-bg-active</code> CSS custom properties on <code>web-ui-select</code>." },
      { label: 'p', content: "Breaking changes:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Remove <code>borderless</code> from <code>web-ui-input</code>, <code>web-ui-textarea</code>, and <code>web-ui-autocomplete</code>; migrate existing <code>borderless</code> usage to <code>variant=\"ghost\"</code>." },
        { label: 'li', content: "Replace <code>web-ui-select</code> <code>variant=\"label\" | \"icon\"</code> with the boolean <code>icon</code> attribute (aligned with <code>web-ui-button icon</code>) so <code>variant</code> controls the trigger surface (<code>glass</code>, <code>secondary</code>, <code>ghost</code>); migrate existing <code>&lt;web-ui-select variant=\"icon\"></code> usage to <code>&lt;web-ui-select icon></code>." }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-55', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9469a31: Add the lucide circle-question-mark icon to the built-in icon registry." },
    { label: 'li', content: "1031cf5: Add lucide zoom-in, zoom-out, rotate-cw, rotate-ccw and check-badge icons to the built-in icon registry." }
    ]
  },
  { label: 'h3', id: 'section-56', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d8f588c: Consolidate shared combobox session orchestration for <code>web-ui-select</code> and <code>web-ui-autocomplete</code> into <code>defineComboboxSession</code> (internal structural refactor with no public behavior changes)." },
    { label: 'li', content: "2be56cd: Extract shared <code>defineDeclarativeOverlay</code> orchestration across <code>popover</code> and <code>tooltip</code> and consolidate theme/fallback overlay container resolution into <code>resolveOverlayRoot</code>." },
    { label: 'li', content: "e369865: Extract internal <code>defineLabelledbyBridge</code> shared primitive to consolidate cross-Shadow-DOM <code>aria-labelledby</code> resolution, native <code>ariaLabelledByElements</code> fast-path binding, AccName text computation, and shared per-root observer lifecycle across <code>web-ui-input-number</code>, <code>web-ui-slider</code>, and <code>web-ui-autocomplete</code>." },
    { label: 'li', content: "c111a7a: Consolidate shared native <code>&lt;dialog></code> modal lifecycle orchestration (<code>native-dialog-presence</code>, <code>open-overlay</code>, <code>scroll-lock</code>, selection clearing, and native close routing) into <code>defineModalDialog</code>, extract <code>trapNestedDialogTabKey</code> for nested modal tab trapping, and colocate single-consumer helpers (<code>nested-drawer-layers</code>, <code>element-height</code>, and <code>pinch-gesture</code>) into their owning components with no public API or behavior changes." },
    { label: 'li', content: "06f1560: Add the <code>octicon:trash-16</code> icon (<code>octiconTrash16</code>) to the built-in icon catalog." },
    { label: 'li', content: "6e4b06b: Update secondary surface background, add <code>--wui-color-text-placeholder</code>, default tooltip text color via <code>--wui-tooltip-color</code>, and add new icons (<code>coolicons</code>, <code>ic:outline-content-copy</code>, <code>radix-icons:trash</code>, <code>akar-icons:more-horizontal</code>)." }
    ]
  },
  { label: 'h2', id: 'section-57', content: "15.0.0" },
  { label: 'h3', id: 'section-58', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "d542cb6: In <code>&lt;web-ui-toast></code>, the string passed to <code>toast()</code> or to any shortcut is written to <code>heading</code> instead of <code>message</code>. <code>message</code> is now optional and carries the body line, <code>toast()</code> accepts a plain string as <code>{ heading }</code>, and the shortcuts take the heading as their first argument with body text in <code>options.message</code>. The heading renders as a single line, so multi-line details belong in <code>message</code>." },
      { label: 'p', content: "Migration: <code>toast('Body text', { heading: 'Title' })</code> becomes <code>toast('Title', { message: 'Body text' })</code>. Callers that only ever passed one short line need no change." }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-59', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "c1bd2ea: - Add <code>drag-handle-only</code> prop to <code>web-ui-drawer</code> to restrict drag hit-testing and resize cursor to the drag handle area." },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Dispatch <code>sidebar-width-change</code> immediately on keyboard splitter adjustments (<code>ArrowLeft</code>/<code>ArrowRight</code>/<code>Home</code>/<code>End</code>) in <code>web-ui-layout</code>." },
        { label: 'li', content: "Prevent <code>web-ui-textarea</code> with <code>autosize</code> from collapsing to <code>0px</code> height when mounted inside a hidden container." }
        ]
      }
      ]
    },
    {
      label: 'li',
      children: [
      { label: 'p', content: "f91fd13: Center the autocomplete dropdown by default: <code>placement</code> now defaults to <code>bottom</code> (panel centered below the trigger) instead of <code>bottom-start</code>. Set <code>placement=\"bottom-start\"</code> explicitly to keep the previous left-aligned expansion." },
      { label: 'p', content: "Theme the scrollbar of every scrollable container: the native scrollports of <code>web-ui-textarea</code> and the <code>web-ui-editable-text</code> editor, the toast container created inside an explicit <code>options.container</code>, and the <code>web-ui-popover</code> panel now adopt the shared scrollbar styles. Popover panels scroll when <code>--wui-popover-max-height</code> is set; the panel stays unconstrained by default, matching the previous behavior." },
      { label: 'p', content: "Adjust empty-state spacing: the gap between the icon and the title grows to 16px, and the gap between the title and the description shrinks to 4px." }
      ]
    },
    { label: 'li', content: "31ecd4e: Add <code>.wui-no-select</code> and <code>.wui-selectable</code> utilities to <code>@greypan/web-ui/classes.css</code> as the shared selection policy, and apply non-selectable chrome to the layout resize handle and drawer drag surfaces." }
    ]
  },
  { label: 'h3', id: 'section-60', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "7922e8b: Keep the icon-to-first-segment gap (<code>--wui-empty-title-margin-top</code>, 16px) when <code>&lt;web-ui-empty></code> renders a description without a title instead of collapsing to the 4px title-to-description gap." },
    { label: 'li', content: "e454d58: The dark-mode raised <code>&lt;web-ui-segmented></code> now mirrors the same bg swap equation as light mode: the track takes the concave variant's indicator surface (<code>#3a3a3c</code>) and the selected indicator takes the concave variant's track surface (<code>#2c2c2e</code>), so the indicator sits one step darker than the track — the light/dark direction is inverted while the cross-variant equation stays identical." },
    { label: 'li', content: "8539e7f: Adjust <code>&lt;web-ui-drawer></code> <code>page-shift</code> from geometric decay (<code>16vw</code>/<code>16vh</code> base) to an uncapped logarithmic curve <code>10 * log2(1 + n)</code> (<code>10vw</code>/<code>10vh</code> for the first layer, steeper tail increments for stacked layers), updating <code>&lt;web-ui-layout></code> mobile drawer docs and tests accordingly." },
    { label: 'li', content: "d13b67a: The dark-mode raised <code>&lt;web-ui-segmented></code> indicator now uses the control surface (<code>#3a3a3c</code>, the same light gray as the secondary button) instead of the page color. <code>&lt;web-ui-select></code> defaults back to <code>bottom-start</code>, so the panel again opens below the trigger aligned to its left edge; pass <code>placement=\"bottom\"</code> to center it." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [c1bd2ea]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.3.0" },
        { label: 'li', content: "@greypan/browser-kit@3.1.3" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-61', content: "14.4.0" },
  { label: 'h3', id: 'section-62', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b940932: Add the <code>wordpress:dashboard</code> icon to the built-in icon registry." }
    ]
  },
  { label: 'h2', id: 'section-63', content: "14.3.0" },
  { label: 'h3', id: 'section-64', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "22821d7: Add <code>--wui-layout-sticky-top</code> to <code>&lt;web-ui-layout></code> so sticky sidebars and headers offset cleanly below custom application title bars." }
    ]
  },
  { label: 'h3', id: 'section-65', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "66e6c29: Release <code>&lt;web-ui-collapse></code> peek masks and glow pseudo-elements once an expansion settles open." },
    { label: 'li', content: "092fe6d: Hide the <code>prefix</code> slot while <code>&lt;web-ui-button></code> is <code>loading</code> so the spinner replaces the leading icon instead of rendering both side by side." },
    { label: 'li', content: "a050c3c: Soften the light-mode <code>--wui-shadow-glass</code> token so <code>.wui-glass</code> surfaces cast a subtler outer shadow." },
    { label: 'li', content: "5f4a9b4: Strengthen primary <code>&lt;web-ui-button></code> hover and active contrast, enable bidirectional overflow scrolling in <code>&lt;web-ui-drawer></code>, and tighten the <code>&lt;web-ui-layout></code> sidebar toggle top margin." },
    { label: 'li', content: "7df0afc: Lighten light-mode neutral surface tokens (control, track, segmented, and sidebar), soften light-mode glass outer and handle shadows, and darken the secondary button background half a step." },
    { label: 'li', content: "2dabb72: Extract the shared <code>MenuSession</code> module under <code>shared/menu-session/</code> and migrate <code>WebUiContextMenu</code> onto it, unifying multi-level submenu lifecycle, portal reconciliation, scroll lock, overlay arbitration, and keyboard/hover interactions." },
    { label: 'li', content: "af56165: Migrate <code>WebUiDropdown</code> onto <code>shared/menu-session/</code> and remove the superseded <code>shared/menu-behavior/</code> and <code>shared/menu-portal/</code> modules." }
    ]
  },
  { label: 'h2', id: 'section-66', content: "14.2.0" },
  { label: 'h3', id: 'section-67', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "1f63434: Support double-clicking the <code>&lt;web-ui-drawer></code> drag handle (<code>.wui-drawer-drag-zone</code> and <code>.wui-drawer-drag-edge</code>) when <code>fullable</code> and <code>draggable</code> are enabled to toggle between the viewport-filling full state and default size." },
    { label: 'li', content: "841a139: Add the boolean <code>no-reveal</code> attribute to <code>&lt;web-ui-theme></code> so appearance changes commit directly without triggering the circular View Transitions reveal." }
    ]
  },
  { label: 'h3', id: 'section-68', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a0ea072: Use GPU-composited <code>translate3d</code> positioning for <code>&lt;web-ui-progress></code> indicator transitions in determinate mode to avoid layout reflows on frequent updates." }
    ]
  },
  { label: 'h2', id: 'section-69', content: "14.1.1" },
  { label: 'h3', id: 'section-70', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "ce42869: Use native scrollbars on coarse-pointer devices (phones and tablets) so component scroll containers restore default platform scrollbar width and colors." }
    ]
  },
  { label: 'h2', id: 'section-71', content: "14.1.0" },
  { label: 'h3', id: 'section-72', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a626394: Add a <code>closed</code> event to <code>&lt;web-ui-dialog></code>, dispatched once after the exit animation finishes and the native dialog leaves the top layer." },
    { label: 'li', content: "f4dfec1: Add a <code>fullable</code> property to <code>&lt;web-ui-drawer></code> (requires <code>draggable</code>) so outward drags or quick flicks snap the drawer to a viewport-filling form, tune drag-to-close distance (35%) and flick velocity (350px/s) thresholds, and add <code>onDepthChange</code> to nested drawer layer stacking." }
    ]
  },
  { label: 'h3', id: 'section-73', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f4dfec1: Fix <code>imagePreview()</code> navigating an extra image during swipe settle and ending settle early on nested transform transitions." }
    ]
  },
  { label: 'h2', id: 'section-74', content: "14.0.0" },
  { label: 'h3', id: 'section-75', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "c04b96d: Rename <code>--wui-layout-mobile-toggle-inset</code> to <code>--wui-layout-mobile-toggle-left</code> (no compatibility alias) and add <code>--wui-layout-mobile-toggle-right</code> and <code>--wui-layout-mobile-toggle-bottom</code> alongside <code>--wui-layout-mobile-toggle-top</code>." },
      { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* Before */</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">web-ui-layout</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">  --wui-layout-mobile-toggle-inset</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">12</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">px</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">;</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* After */</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">web-ui-layout</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">  --wui-layout-mobile-toggle-left</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">12</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">px</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">;</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span></code></pre>", lang: "css", path: './codeblock/5dec8fd445ae.css' }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-76', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c04b96d: Lift overflow clipping on <code>&lt;web-ui-collapse></code> once the expand transition settles so focus rings, shadows, and intentional horizontal overflow remain visible." },
    { label: 'li', content: "c04b96d: Make <code>&lt;web-ui-slider></code> tick marks clickable so clicking a tick selects the nearest tick value, and expand the slider thumb pill only when a press starts directly on the thumb." }
    ]
  },
  { label: 'h3', id: 'section-77', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c04b96d: Replace the browser focus outline on the <code>&lt;web-ui-layout></code> sidebar resize handle with the 3px accent bar, and draw a theme-aware hairline ring on the <code>&lt;web-ui-slider></code> thumb for legibility on light surfaces." }
    ]
  },
  { label: 'h2', id: 'section-78', content: "13.0.0" },
  { label: 'h3', id: 'section-79', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "57f4091: Open <code>&lt;web-ui-context-menu></code> with a Space key hold and retain the ContextMenu key; remove the <code>Shift+F10</code> shortcut." },
    { label: 'li', content: "57f4091: Add <code>sport</code> mode to <code>&lt;web-ui-progress></code> and remove <code>indeterminate</code>, <code>--wui-progress-indeterminate-duration</code>, and the <code>wui-progress-indeterminate</code> keyframes." }
    ]
  },
  { label: 'h3', id: 'section-80', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "57f4091: Add a neutral control shade token and subtly cool-gray interaction states for light navigation and secondary buttons." }
    ]
  },
  { label: 'h3', id: 'section-81', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "57f4091: Keep toast notifications and portal overlays inside modal dialogs positioned relative to the viewport during drawer page-shift motion." },
    { label: 'li', content: "57f4091: Unify neutral surfaces and text around a subtly cool gray palette, restore pressed button and segmented feedback when pointers leave in WebKit, and export additional scan, stop, Finder, and navigation icons." }
    ]
  },
  { label: 'h2', id: 'section-82', content: "12.4.0" },
  { label: 'h3', id: 'section-83', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "fe802db: Add configurable component sizing for switches, badges, menu items, step buttons, and built-in clear and close buttons, and refine mobile layout and drawer geometry." }
    ]
  },
  { label: 'h3', id: 'section-84', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "fe802db: Use white foregrounds for accent actions in dark mode, adopt the CodeX check icon for checkboxes, support configurable selection control sizes, and keep dialog and drawer controls keyboard reachable." },
    { label: 'li', content: "f966cdc: Move <code>@iconify/types</code> to <code>dependencies</code> so consumers can resolve <code>IconifyIcon</code> in published type declarations." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [f966cdc]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@3.1.2" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-85', content: "12.3.0" },
  { label: 'h3', id: 'section-86', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "53fa534: Redesign <code>trigger</code> across the overlay family (<code>web-ui-tooltip</code>, <code>web-ui-popover</code>, <code>web-ui-dropdown</code>, <code>web-ui-select</code>, <code>web-ui-autocomplete</code>) on a shared <code>defineTriggerController</code> state machine (<code>click</code>, <code>hover</code>, <code>focus</code>, <code>none</code>, string-only), add <code>show-delay</code> / <code>hide-delay</code>, replace <code>web-ui-dropdown</code>'s <code>openMenu()</code> / <code>closeAll()</code> with <code>show()</code> / <code>hide()</code>, and rename <code>web-ui-select</code>'s appearance prop from <code>trigger</code> to <code>variant</code>." },
    { label: 'li', content: "53fa534: Gate automatic overlay opening on content presence across <code>autocomplete</code>, <code>select</code>, <code>dropdown</code>, <code>popover</code>, and <code>tooltip</code>." },
    { label: 'li', content: "f27a2c1: Make <code>&lt;web-ui-layout></code> <code>mobile</code> a controlled boolean property and remove <code>mobile-change</code>; change the default <code>&lt;web-ui-icon></code> size from <code>18px</code> to <code>16px</code>; default tooltip triggers to hover-only; align overlay dismissal with enabled triggers; add input autofill hints, configurable autocomplete input slots, configurable popover panel padding, and a popover link arrow-key navigation helper." },
    { label: 'li', content: "f05a76b: Add a <code>separator</code> prop to <code>&lt;web-ui-grouped-text></code> rendered via CSS generated content so copy and find keep the continuous value, and export <code>iconGallery</code> from <code>@greypan/web-ui/icons</code>." }
    ]
  },
  { label: 'h3', id: 'section-87', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f27a2c1: Export additional icons (<code>ci:settings-future</code>, <code>lucide:house</code>, <code>lucide:shopping-cart</code>, <code>tabler:tag-plus</code>, <code>tabler:clock-plus</code>) and guard theme view-transition reveals against repeated input." },
    { label: 'li', content: "53fa534: Center <code>&lt;web-ui-grouped-text></code> separator spacing between groups and align keyboard active styling with hover for <code>web-ui-option</code> and <code>web-ui-dropdown-item</code>." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [7eefb10]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.2.0" },
        { label: 'li', content: "@greypan/browser-kit@3.1.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-88', content: "12.2.0" },
  { label: 'h3', id: 'section-89', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "009b99a: Add <code>&lt;web-ui-grouped-text></code> for visually grouping card numbers, phone numbers, and amounts via <code>letter-spacing</code> while keeping selection and clipboard copy on the original continuous string." },
    { label: 'li', content: "009b99a: Support multi-gesture <code>trigger</code> sets on <code>&lt;web-ui-popover></code> and <code>&lt;web-ui-tooltip></code>." },
    { label: 'li', content: "009b99a: Add the imperative <code>shake()</code> feedback helper and <code>page-shift</code> support on <code>&lt;web-ui-drawer></code> (also enabled on <code>&lt;web-ui-layout></code>'s mobile sidebar drawer)." }
    ]
  },
  { label: 'h3', id: 'section-90', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "009b99a: Hide <code>&lt;web-ui-autocomplete></code>'s empty dropdown panel immediately instead of fading out an empty padded strip." }
    ]
  },
  { label: 'h2', id: 'section-91', content: "12.1.0" },
  { label: 'h3', id: 'section-92', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0e77c22: Add <code>&lt;web-ui-progress></code> for linear progress with custom ranges, optional percentage readout, ARIA synchronization, and public CSS parts." },
    { label: 'li', content: "0e77c22: Add <code>sidebar-collapsible</code> and <code>--wui-layout-viewport-height</code> to <code>&lt;web-ui-layout></code>, <code>--wui-toast-top-offset</code> to toast containers, <code>trigger=\"icon\"</code> to <code>&lt;web-ui-select></code>, and replace <code>&lt;web-ui-dialog></code>'s <code>horizontal</code> boolean with <code>footer-orientation</code> (<code>vertical</code> | <code>horizontal</code>)." },
    { label: 'li', content: "425a950: Add <code>placement</code> (default <code>bottom-start</code>) to <code>&lt;web-ui-select></code> and <code>&lt;web-ui-autocomplete></code>." },
    { label: 'li', content: "0e77c22: Make imperative spinner overlays non-modal and pointer-transparent, forward <code>aria-label</code> in <code>&lt;web-ui-segmented-trigger></code>, and export additional icons (<code>ant-design:sync-outlined</code>, <code>ic:round-menu-open</code>, Lucide, and Tabler glyphs)." }
    ]
  },
  { label: 'h3', id: 'section-93', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0e77c22: Keep <code>&lt;web-ui-dialog></code> footer and <code>&lt;web-ui-select></code> trigger slots layout-only without child-specific sizing overrides." }
    ]
  },
  { label: 'h2', id: 'section-94', content: "12.0.0" },
  { label: 'h3', id: 'section-95', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "137c540: Remove the <code>@greypan/web-ui/scrollbars</code> and <code>@greypan/web-ui/scrollbars.css</code> subpaths and the optional <code>overlayscrollbars</code> peer dependency. Scrollbars now use native CSS via <code>--wui-scrollbar-handle</code>, mirrored onto <code>documentElement</code> by <code>&lt;web-ui-theme></code>." },
      { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">html</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">  scrollbar-color</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">var</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">--wui-scrollbar-handle</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">) </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">transparent</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">;</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span></code></pre>", lang: "css", path: './codeblock/1288bf0545d8.css' }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-96', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "aebf774: Trap Tab focus inside <code>&lt;web-ui-dialog></code> and <code>&lt;web-ui-drawer></code>, associate open tooltips via <code>aria-description</code>, forward <code>aria-label</code> in segmented controls, and unify built-in accessible names behind a fixed-English table with <code>aria-*</code> override props (<code>aria-close-label</code>, <code>aria-dialog-label</code>, <code>aria-clear-label</code>, <code>aria-decrease-label</code>, <code>aria-increase-label</code>, and <code>ariaLabels</code> on <code>imagePreview</code> / <code>layout</code>)." },
    { label: 'li', content: "9787a15: Remove <code>\"./package.json\"</code> from the package <code>exports</code> map." },
    { label: 'li', content: "8cb3f56: Add <code>no-sidebar</code> to <code>&lt;web-ui-layout></code> to render banner, header, content, and tabbar regions without sidebar chrome." }
    ]
  },
  { label: 'h3', id: 'section-97', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "8cb3f56: Complete toast dismissal once from its panel transition or fallback and cancel pending dismissals on disconnect or re-show." },
    { label: 'li', content: "Updated dependencies [9787a15]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [8cb3f56]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.1.0" },
        { label: 'li', content: "@greypan/browser-kit@3.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-98', content: "11.2.0" },
  { label: 'h3', id: 'section-99', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "be69536: Remove <code>&lt;web-ui-empty></code>'s <code>size</code> prop in favor of granular CSS custom properties (<code>--wui-empty-icon-size</code>, <code>--wui-empty-icon-color</code>, <code>--wui-empty-icon-opacity</code>, <code>--wui-empty-title-*</code>, <code>--wui-empty-description-*</code>) and switch the default glyph to inline <code>andrsrxn:inbox</code>." },
    { label: 'li', content: "be69536: Standardize disabled state on <code>disabled</code> alone: <code>&lt;web-ui-button></code> no longer delegates <code>aria-disabled</code> or blocks clicks via <code>aria-disabled=\"true\"</code>, and <code>&lt;web-ui-collapse></code> applies <code>disabled</code> directly to its trigger while dropping cross-shadow <code>aria-controls</code>." }
    ]
  },
  { label: 'h2', id: 'section-100', content: "11.1.0" },
  { label: 'h3', id: 'section-101', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "6baecc3: Export <code>@greypan/web-ui/classes.css</code> with reusable <code>.wui-glow</code> and <code>.wui-glass</code> surfaces (plus <code>--wui-glass-blur</code> and <code>--wui-glass-saturation</code>), and keep <code>&lt;web-ui-layout></code> <code>header-glow</code> flush with header edges." },
    { label: 'li', content: "fea85a3: Add a <code>color</code> property to <code>&lt;web-ui-spinner></code> defaulting to the theme secondary text color." },
    { label: 'li', content: "de69393: Add <code>--wui-color-on-danger</code> to <code>&lt;web-ui-theme></code> for badge count text." },
    { label: 'li', content: "046addb: Align dark-mode raised <code>&lt;web-ui-segmented></code> contrast and introduce <code>--wui-color-surface-segmented-track</code>." }
    ]
  },
  { label: 'h3', id: 'section-102', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9eec040: Improve accessibility, keyboard navigation, focus restoration, and positioning across <code>input</code>, <code>textarea</code>, <code>input-number</code>, <code>radio-group</code>, <code>checkbox</code>, <code>switch</code>, <code>segmented</code>, <code>select</code>, <code>autocomplete</code>, <code>dropdown</code>, <code>dialog</code>, <code>collapse</code>, <code>slider</code>, <code>tooltip</code>, <code>toast</code>, <code>avatar</code>, <code>badge</code>, <code>back-top</code>, <code>button</code>, <code>button-group</code>, <code>editable-text</code>, <code>image-preview</code>, <code>middle-ellipsis</code>, <code>spinner</code>, and <code>svg-draw-lines</code>." }
    ]
  },
  { label: 'h2', id: 'section-103', content: "11.0.0" },
  { label: 'h3', id: 'section-104', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "2d6d7e6: Switch all built-in component accessible names and native form validation strings to English." },
    { label: 'li', content: "2d6d7e6: Redesign the <code>&lt;web-ui-slider></code> thumb as a resting circle that elongates into a capsule on press/drag; rename <code>--wui-slider-thumb-height</code> to <code>--wui-slider-thumb-thickness</code>, <code>--wui-slider-thumb-width</code> to <code>--wui-slider-thumb-length</code>, and remove <code>--wui-slider-height</code>." }
    ]
  },
  { label: 'h2', id: 'section-105', content: "10.2.1" },
  { label: 'h3', id: 'section-106', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "ed17d76: Align value clamping, <code>change</code> event emission, <code>precision</code> formatting, element-identity group selection, and keyboard activation across <code>slider</code>, <code>input</code>, <code>input-number</code>, <code>switch</code>, <code>radio-group</code>, and <code>checkbox-group</code>." }
    ]
  },
  { label: 'h2', id: 'section-107', content: "10.2.0" },
  { label: 'h3', id: 'section-108', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3f185aa: Lower the default <code>--wui-scale-enter</code> for anchored floating panels, toasts, and image preview from <code>0.95</code> to <code>0.9</code>." }
    ]
  },
  { label: 'h3', id: 'section-109', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3f185aa: Measure untransformed dimensions when deciding which side <code>&lt;web-ui-context-menu></code> opens a submenu on." }
    ]
  },
  { label: 'h2', id: 'section-110', content: "10.1.2" },
  { label: 'h3', id: 'section-111', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "450e918: Scope <code>&lt;web-ui-context-menu></code> item activation using <code>event.eventPhase</code> so calling <code>close()</code> inside an item callback reliably exits the top layer first." },
    { label: 'li', content: "1e2a277: Anchor the long-press trailing-event absorption window to <code>pointerup</code> rather than menu open time." }
    ]
  },
  { label: 'h2', id: 'section-112', content: "10.1.1" },
  { label: 'h3', id: 'section-113', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f083706: Apply the blurred fade treatment to <code>&lt;web-ui-collapse></code> peek edges, style internal component scrollbars with the shared theme, remove the rounded background box behind <code>&lt;web-ui-empty></code> icons, lighten the light-mode resting scrollbar thumb, and sync <code>&lt;web-ui-segmented></code> drag indicator width with the hovered trigger." }
    ]
  },
  { label: 'h2', id: 'section-114', content: "10.1.0" },
  { label: 'h3', id: 'section-115', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9416d30: Add the <code>@greypan/web-ui/vite</code> entry exporting <code>webUiOptimizeDeps</code> for Vite dependency pre-bundling." }
    ]
  },
  { label: 'h2', id: 'section-116', content: "10.0.0" },
  { label: 'h3', id: 'section-117', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3adfd77: Add a <code>header</code> chrome slot to <code>&lt;web-ui-dialog></code> aligned with <code>&lt;web-ui-drawer></code> and replace the <code>body</code> escape hatch with the <code>headless</code> boolean attribute." }
    ]
  },
  { label: 'h2', id: 'section-118', content: "9.1.0" },
  { label: 'h3', id: 'section-119', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "617457a: Add <code>&lt;web-ui-middle-ellipsis></code> for single-line middle text truncation preserving head and tail characters." },
    { label: 'li', content: "617457a: Expose mobile viewport state on <code>&lt;web-ui-layout></code> and add the <code>@greypan/web-ui/scrollbars</code> subpath." }
    ]
  },
  { label: 'h3', id: 'section-120', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "617457a: Fix dark-mode <code>&lt;web-ui-context-menu></code> fallback colors, <code>&lt;web-ui-dialog></code> / <code>&lt;web-ui-drawer></code> content overflow and stray focus rings, <code>&lt;web-ui-dialog closable></code> close button offsets, Safari <code>header-glow</code> top bleed, scrollbar auto-hide delay, and input placeholder typography." }
    ]
  },
  { label: 'h2', id: 'section-121', content: "9.0.0" },
  { label: 'h3', id: 'section-122', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3c81816: Change <code>--wui-dialog-max-height</code> to cap the dialog content area, close <code>&lt;web-ui-autocomplete></code> when filtering yields no matches, change <code>&lt;web-ui-empty></code> <code>size</code> to a pixel number (default <code>56</code>), reorganize glass custom properties by layer, and stop components from auto-registering sibling custom elements." }
    ]
  },
  { label: 'h3', id: 'section-123', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3c81816: Add <code>commit-on-unmount</code> to <code>&lt;web-ui-editable-text></code>, <code>long-press</code> to <code>&lt;web-ui-context-menu></code>, <code>closable</code> to <code>&lt;web-ui-dialog></code>, <code>select()</code> to <code>&lt;web-ui-input></code>, <code>readonly</code> to <code>&lt;web-ui-editable-text></code>, <code>resolved-appearance</code> to <code>&lt;web-ui-theme></code>, logarithmic nested drawer peek (<code>--wui-drawer-nested-peek-base</code>), <code>--wui-layout-sidebar-toggle-width</code>, <code>--wui-button-group-divider-length</code>, and typography/spacing scale tokens on <code>&lt;web-ui-theme></code>." }
    ]
  },
  { label: 'h3', id: 'section-124', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3c81816: Make <code>&lt;web-ui-context-menu></code> modal via native <code>&lt;dialog></code> with Floating UI positioning and safe-area clamping; fix form-associated disabled recovery, form submit/reset forwarding, drawer drag-zone header/footer yielding, scroll lock without zeroing <code>window.scrollY</code>, accent-derived <code>--wui-color-focus-ring</code>, Iconify 16x16 fallback sizing, empty label gap collapse on radio/checkbox, textarea autosize recomputation, and theme view-transition stability; remove unused <code>--wui-layer-base</code> and <code>--wui-layout-header-glow-color</code>." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [3c81816]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.0.1" },
        { label: 'li', content: "@greypan/browser-kit@3.0.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-125', content: "8.0.0" },
  { label: 'h3', id: 'section-126', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "62bdbec: Remove the <code>transition</code> prop from <code>&lt;web-ui-theme></code> in favor of automatic View Transitions gated by reduced-motion preferences." }
    ]
  },
  { label: 'h3', id: 'section-127', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "62bdbec: Add <code>&lt;web-ui-editable-text></code> (with <code>select()</code>), add a <code>trigger</code> slot to <code>&lt;web-ui-autocomplete></code>, mirror <code>&lt;web-ui-theme></code> <code>--wui-color-page</code> onto <code>document.documentElement</code>, and add <code>variant</code> (<code>inset</code> | <code>raised</code>) to <code>&lt;web-ui-segmented></code>." }
    ]
  },
  { label: 'h3', id: 'section-128', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "62bdbec: Keep anchored overlay panels registered through exit transitions, restore dark-mode menu/sidebar translucency, and fix theme view-transition stylesheet capture ordering." }
    ]
  },
  { label: 'h2', id: 'section-129', content: "7.0.0" },
  { label: 'h3', id: 'section-130', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "5be1ee4: Replace toast deduplication-and-drop with upsert semantics and remove <code>toast.updateMessage()</code>." }
    ]
  },
  { label: 'h3', id: 'section-131', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "5be1ee4: Align drawer drag-to-close velocity with swipe-dismiss semantics, add <code>direction</code> to <code>&lt;web-ui-radio-group></code> and <code>&lt;web-ui-checkbox-group></code>, add reverse/manual playback options to <code>&lt;web-ui-svg-draw-lines></code>, arbitrate Escape to close only the innermost overlay, and internalize theme transitions inside <code>&lt;web-ui-theme></code>." }
    ]
  },
  { label: 'h3', id: 'section-132', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "5be1ee4: Consolidate open-overlay ownership, fix modal reconciliation on DOM reattachment, refine toast hover pause and timers, align selection-control shells, and tune dialog entrance scale defaults." }
    ]
  },
  { label: 'h2', id: 'section-133', content: "6.4.0" },
  { label: 'h3', id: 'section-134', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "4151251: Align overlay motion timing and scale defaults across floating panels and expose missing motion custom properties." }
    ]
  },
  { label: 'h3', id: 'section-135', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "4151251: Flatten pressed and dragging handle shadows on <code>switch</code>, <code>segmented</code>, and <code>slider</code>." }
    ]
  },
  { label: 'h2', id: 'section-136', content: "6.3.1" },
  { label: 'h3', id: 'section-137', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "fc05655: Make <code>&lt;web-ui-svg-draw-lines></code> layout-neutral so wrapping an icon introduces no extra box height or vertical shift." }
    ]
  },
  { label: 'h2', id: 'section-138', content: "6.3.0" },
  { label: 'h3', id: 'section-139', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a00fc1b: Add imperative <code>imagePreview()</code> with pan, pinch/wheel zoom anchored at the cursor/midpoint, and opt-in presentation controls (<code>nav</code>, <code>toolbar</code>, <code>closable</code>, <code>indicator</code>, <code>swipe</code>, <code>noScrollLock</code>, <code>noBackdropClose</code>); add <code>peek</code> to <code>&lt;web-ui-collapse></code>; retire <code>--wui-duration-menu-enter/exit</code> and <code>--wui-duration-overlay-enter/exit</code> in favor of dedicated motion tokens." }
    ]
  },
  { label: 'h3', id: 'section-140', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a00fc1b: Fix iOS Safari dialog/backdrop/touch drag compatibility, prevent orphaned empty popover portals, add composition-aware overlay ownership and async positioning generation guards, add configurable dialog spacing tokens, and refine pressed glass handles." }
    ]
  },
  { label: 'h2', id: 'section-141', content: "6.1.0" },
  { label: 'h3', id: 'section-142', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d0a9f32: Expose drawer drag zone/bar tokens (<code>--wui-drawer-drag-zone-size</code>, <code>--wui-drawer-drag-bar-thickness</code>, <code>--wui-drawer-drag-bar-length</code>), add semantic radius tokens (<code>--wui-radius-control</code>, <code>--wui-radius-menu</code>, <code>--wui-radius-overlay</code>), align observable token fallbacks, and remove the non-existent <code>./icons/*</code> subpath export." }
    ]
  },
  { label: 'h3', id: 'section-143', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d0a9f32: Consolidate shared overlay/menu/combobox/form-association helpers and fix input focus-ring transitions." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [d0a9f32]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@3.0.0" },
        { label: 'li', content: "@greypan/js-kit@3.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-144', content: "6.0.0" },
  { label: 'h3', id: 'section-145', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c310d9f: Remove <code>--wui-layout-sidebar-bg</code> in favor of <code>--wui-color-surface-overlay</code>, and rename <code>&lt;web-ui-drawer></code>'s <code>request-only</code> prop to <code>controlled</code> (no alias)." }
    ]
  },
  { label: 'h3', id: 'section-146', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c310d9f: Add desktop sidebar drag-to-resize on <code>&lt;web-ui-layout></code>, <code>draggable</code> / nested stacking / <code>--wui-drawer-inset</code> on <code>&lt;web-ui-drawer></code>, <code>controlled</code> on <code>&lt;web-ui-dialog></code>, single-element two-slot <code>&lt;web-ui-collapse></code>, <code>allow-custom-value</code> and empty slot on <code>&lt;web-ui-autocomplete></code>, ghost-form borderless inputs, and unified drag gestures on <code>switch</code>, <code>segmented</code>, and <code>slider</code>." }
    ]
  },
  { label: 'h3', id: 'section-147', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c310d9f: Align shared <code>--wui-control-size</code> baseline to <code>36px</code>, resolve portal overlays inside open native dialogs with live framework rendering support, isolate <code>.wui-glass</code> inherited variables, fix drawer rebound spring <code>fill: 'both'</code>, and make hover/active backgrounds instant." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [c310d9f]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@2.2.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-148', content: "4.0.0" },
  { label: 'h3', id: 'section-149', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "1e52bc4: Refactor CSS custom property contracts with no compatibility aliases:" },
      { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* Selected token renames */</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* --wui-color-text-muted        -> --wui-color-text-secondary */</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* --wui-color-text-faint        -> --wui-color-text-tertiary */</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* --wui-focus-ring              -> --wui-color-focus-ring + --wui-focus-ring-width */</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* --wui-button-size             -> --wui-control-size */</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* --wui-shadow-pop              -> --wui-shadow-panel */</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">/* --web-ui-back-top-*           -> --wui-back-top-* */</span></span></code></pre>", lang: "css", path: './codeblock/8722ed2d1ff0.css' }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-150', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "1e52bc4: Unify native form-associated control <code>reset()</code> and state restoration lifecycles, and derive <code>&lt;web-ui-button-group></code> child styling internally instead of injecting <code>group</code>/<code>last</code>/<code>direction</code> attributes." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [1e52bc4]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@2.0.0" },
        { label: 'li', content: "@greypan/browser-kit@2.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-151', content: "3.0.0" },
  { label: 'h3', id: 'section-152', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "28a8dc5: Narrow framework type integrations (remove global Vue <code>ComponentCustomProps</code> augmentation and React lowercase <code>oninput</code>/<code>onchange</code> aliases, require <code>@types/react >= 19</code> and <code>vue >= 3.5</code>, add <code>WebUiEvent&lt;Component, EventName></code>), and stop group-managed child controls (<code>checkbox</code>, <code>radio</code>, <code>segmented-trigger</code>) from bubbling duplicate <code>input</code>/<code>change</code> events outside their parent group." }
    ]
  },
  { label: 'h3', id: 'section-153', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "28a8dc5: Add <code>readonly</code> to <code>web-ui-input</code>, <code>web-ui-input-number</code>, and <code>web-ui-autocomplete</code>, and dispatch composed <code>change</code> events across shadow boundaries on form text/number controls." }
    ]
  },
  { label: 'h3', id: 'section-154', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "28a8dc5: Fix overlay width calculation and theme-scoped portal mounting for <code>select</code>, <code>autocomplete</code>, and <code>dropdown</code>." }
    ]
  },
  { label: 'h2', id: 'section-155', content: "2.1.2" },
  { label: 'h3', id: 'section-156', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "7db6d3e: Standardize custom element boolean attributes and replace default-true properties with semantic opt-out attributes." }
    ]
  },
  { label: 'h2', id: 'section-157', content: "2.1.0" },
  { label: 'h3', id: 'section-158', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "fff1c60: Fix React custom element JSX event typings to use exact event names (<code>onopen-change</code>, <code>ontoast-close</code>)." }
    ]
  },
  { label: 'h3', id: 'section-159', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "fff1c60: Propagate disabled state from <code>checkbox-group</code>, <code>radio-group</code>, and <code>segmented</code> to child controls without mutating child <code>disabled</code> properties." }
    ]
  },
  { label: 'h2', id: 'section-160', content: "2.0.0" },
  { label: 'h3', id: 'section-161', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0a50d35: Standardize public component contracts on Pointer Events, native form association, and unified <code>input</code>/<code>change</code> events: rename <code>&lt;web-ui-switch></code> <code>open</code> to <code>checked</code>, remove <code>open-change</code> / <code>update:checked</code> / <code>value-changed</code> / <code>visible-change</code> and <code>&lt;web-ui-switch></code> <code>show()</code>/<code>close()</code>, and migrate mouse hover/down handlers to pointer events." }
    ]
  },
  { label: 'h2', id: 'section-162', content: "1.4.0" },
  { label: 'h3', id: 'section-163', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "be4008b: Replace the <code>react</code> peer dependency with <code>@types/react</code> and standardize workspace dependency externalization." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [be4008b]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@1.7.2" },
        { label: 'li', content: "@greypan/js-kit@1.6.2" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-164', content: "1.0.1" },
  { label: 'h3', id: 'section-165', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/browser-kit@1.0.1" }
        ]
      }
      ]
    }
    ]
  }
]

export default meta
