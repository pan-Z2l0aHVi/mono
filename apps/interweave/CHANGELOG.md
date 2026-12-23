# @greypan/interweave

## 0.3.0

### Minor Changes

- c75817a: Support MCP UI filter synchronization (`ui_get_view_state`, `ui_apply_filter`, `ui_clear_filter`) with automatic Library/Gallery view routing, add the Library advanced filter drawer, and align filter/sort capabilities across backend, MCP, Library, and Gallery.

### Patch Changes

- 1dfd3bb: Use adaptive Cloudflare Images widths for gallery thumbnails, restrict video thumbnail backfill to writable backend routes, and keep full-resolution originals for detail and preview views.
- 7d93f9b: Switch star map planets to independent variable-gap Kepler orbits with enlarged speed spread, optimize Canvas 2D culling and batching, refine visual polish (top-down rings, physically lagging comet tails, consistent LOD body sizing, thinner micro rings, gentle focus dimming, dark-theme canvas/header, livelier N-body star wobble, faster galactic rotation, default cursor, drawer preview focus sync), prevent initial nav focus on desktop WebView launch, fall back archive URL previews to the drawer empty state, switch tag-management icons to `pepicons-pop:hash-circle`, and keep source web preview windows directly below spawned child windows on macOS.

## 0.2.0

### Minor Changes

- 1a422be: Update library list download progress to a pie-variant progress circle placed to the right of tags, redesign gallery card download progress as a centered frosted glass overlay, and extend the download completion toast to 6 seconds with a "Show" action button that reveals the downloaded file in the system file manager.
- 6ea48ff: Remember video and audio volume/mute preferences separately across restarts and retain per-resource playback rate and progress for the current session in PreviewDrawer and Gallery inline audio (resetting progress on end while preserving rate). Synchronize TopMenu disabled states in real time across platform zoom bounds, updater check availability, website/window state, route/history, text selection, editable focus, and blocking modals, including Windows custom titlebar edit roles without OS clipboard polling.

### Patch Changes

- a59ea42: Refine gallery card title hover/focus underline to wrap across multiple lines and retract in the reverse direction on mouseout/blur
- c94cf55: Remove redundant `font-[system-ui,sans-serif]` overrides from drawers so they inherit the global Tailwind v4 default font stack.
- e609839: Replace the circular frosted-disc download overlay on gallery cards with a theme-adaptive `.wui-glow` radial halo, keep the progress ring and spinner in the default accent color, and center the overlay across the full card for all media types including audio.
- 0ba70d6: Add KeepAlive scroll preservation to the Gallery page and fix dense multi-tag starmap layout divergence with co-orbital ring packing and adaptive macro LOD zoom.
- ef0ae55: Fix preview drawer initial focus when opened with the Space key so releasing Space does not expand the More actions menu, prevent overlapping forced labels in the star map during search/hover, fix English singular/plural copy in the link and import dialogs, and align the Library multi-select exit button with the Gallery Done label.
- 7ba0db2: Unify tag management/edit icons to `lucide:hash` (keeping tag `#` prefixes unchanged) and classify archive URLs (such as `.zip`) as `archive` instead of `web`.
- 7f90d6b: Spawn ephemeral child web preview windows when opening new-window links (`target="_blank"`, `window.open`, or context-menu Open Link in New Window) on macOS and Linux, enable native back/forward swipe gestures, and close all child preview windows when switching resources or closing the primary preview window.
- 497cc16: Fix macOS and Linux crash and race hazards when opening or closing child web preview windows.

## 0.1.9

### Patch Changes

- 843e930: Update batch URL import progress in real time as backend progress events arrive, accept `skipped` progress events, and update queue/progress state before async preview release.
- 5bec66d: Restore a visible caret in the resource detail drawer note textarea by setting `--wui-color-caret` instead of host `caret-color`.
- 4f4b0f5: Restyle selected tags in the gallery advanced filter drawer as neutral gray capsules with primary text and colored `#`, and stop star map orbit-line hover at the minimum LOD, low zoom, and tiny on-screen orbits.
- 6f48387: Fix the macOS web preview window resurfacing as a blank white screen stuck on the loading title and becoming unclosable after soft-hide.
- 9d7dac2: Lift the gallery card selection checkbox above the audio card cover stacking layer so music cards display the top-left selection checkbox in selection mode.
- c14830c: Switch the gallery advanced filter drawer tag filter combobox to the `secondary` variant and align its horizontal and top spacing (`16px`) with the card content edge.
- 6654635: Rename gallery cards inline directly on the card from the context menu without layout shift while keeping masonry virtualization heights in sync, and improve remote URL wallpaper downloads with anti-hotlink headers, a 60s timeout, and decoded image format cache extensions.
- 5b6a450: - Publish Linux x64 `.deb` packages (`interweave-<version>-linux-x64.deb`) alongside macOS and Windows installers in GitHub Releases.
- 9ad6f4d: Downscale the bundled frontend splash image from 1024x1024 to lossless 384x384 RGBA, add a dedicated 64x64 `favicon-64.png`, declare explicit `width`, `height`, and `fetchpriority="high"` attributes on the startup splash image, and add a page `<meta name="description">`.
- c60999e: Polish star map orbital spacing, rendering layering, initial fit zoom, and wide spiral arms; unify tag management action icons to `coolicons:hash`, cap the library toolbar tag filter width at `280px`, and keep selected tags visible and checked inside the edit-tags dialog dropdown.
- 362c292: Fix URL availability probing to honor system and environment proxy settings (`HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY` and macOS system proxy) with a configurable toggle, follow multi-hop redirects while preserving all-paths-301-to-homepage dead-link detection, retry transient network errors once, and preserve existing availability as `inconclusive` instead of overwriting healthy sources to `available: false` on network-layer failures.
- ce4f72a: - Show the resource type label in the secondary metadata row of library list items.
  - Add an Appearance setting to capture a random video frame instead of the opening frame for cached video thumbnails, with isolated cache keys and live thumbnail refresh.
- ffc2645: Extract embedded ID3v2 cover artwork from RIFF/WAVE (`id3 ` / `ID3 `) chunks in `formatprobe.ExtractArtwork` so WAV audio thumbnails render consistently on Windows, Linux, macOS, and remote URLs.
- 193028f: Add an official website entry to the Help menu and open the product website once after upgrading to a newer stable version.

## 0.1.8

### Patch Changes

- d216fa5: Refine the map view celestial rendering, orbit styling, and multi-star kinematics: replace soft star coronas with layered geometric halos and clean focus rings, add directional gradient highlights to orbits and gravity links, scale star diameters to 2x–4x planet diameter by associated resource count, and amplify N-body relative motion for 3+ star systems.
- 8c88ca6: Append a non-breaking right-side external arrow (`↗`) to non-image `http(s)` links in Markdown preview.
- 3005aad: Move the automatic startup update check toggle into the main General settings group and add a "Skip This Version" action alongside "Remind Me Later" and "Install Update" in the native updater dialog across macOS, Windows, and Linux. Upgrade tag filtering in the library toolbar, tag editing dialog, and gallery advanced filter drawer to multi-select comboboxes, refresh tag action icons, and refine tag pill hover feedback, segmented control sizing, and reset button hover styling in the gallery filter drawer.
- f8cedfd: Unify Interweave navigation and UI terminology to `资源库 · 画廊 · 星图` (`Library · Gallery · Map`).

## 0.1.7

### Patch Changes

- 955736c: Complete non-selectable chrome rules (`wui-no-select` / `user-select: none`) across Interweave tags, toolbars, map search results, window drag regions, and native buttons.
- a882436: Redesign Interweave tag pills with frameless colored `coolicons:hash` icons, ultra-light borderless filter chips, tighter `#`-to-label spacing (`gap-0.5`), and non-scaling press feedback (`active:opacity-70`).

## 0.1.6

### Patch Changes

- 0566132: Refine `/map` cosmos rendering, orbital physics, and interactions: give every planet an exclusive Keplerian orbit with host-star-directed shading and equal-probability ring/moon decorations, redesign stars, comets, and spiral arms, add bounded N-body wobble for multi-star clusters, show planet orbits on hover only, align the focus pill and header view controls with contextual fit-view, and guard list row previews against long-press text selection.

## 0.1.5

### Patch Changes

- 21724cb: Fix untranslated recovery scan status labels in `RestoreDialog` when using the English locale.
- 511d2a9: Improve accessibility semantics and design token consistency across the desktop UI:
  
  - Remove nested `<main>` landmarks inside the library and gallery pages so only the root layout exposes a `<main>` landmark.
  - Decouple gallery card click triggers from nested interactive media controls, upgrade the audio progress scrub bar to a keyboard-accessible `role="slider"` supporting arrow keys and `Home`/`End`, and bind dialog accessible labels on the settings dialog as DOM properties.
  - Replace hardcoded grays, overlay surfaces, divider variables, and warning colors across navigation, library dialogs, drawers, rows, and map overlays with semantic `--wui-*` theme tokens.
- b7db111: Fix cold-start manual file reconciliation, file-watcher move-queue backpressure, Windows backup cleanup fallback, media preview keyboard shortcut guards, accessibility property bindings and forced-colors focus rings, and frontend build/icon task routing.
- a2bb4a4: Split desktop frontend bundles with Rolldown code splitting and load library/settings dialogs asynchronously to reduce initial bundle size.
- eeed6c6: Soften dark mode active sidebar navigation item fill to subtle translucent white (`white/8`, hover `11%`, active `15%`) for cleaner contrast against the dark sidebar surface.
- 67445ec: Update the gallery view-size selector trigger icon to `lucide:gallery-horizontal-end` and align the global route progress bar track color with `--wui-color-page` across light and dark modes.
- 4ea7eb5: Upgrade vulnerable Go dependency (`golang.org/x/net` to `v0.64.0`) to remediate known CVEs (`GO-2026-7051`, `GO-2026-7052`).
- 3ca7ca1: Align Go module toolchain to 1.26.4 and resolve static analysis findings across SQLite row/statement closing and error checks, sync.Pool pointer boxing, log formatting, and unhandled close errors.
- c7fd174: Preserve the 136px width on the MCP port number input in Settings.
- e88dc91: Use pointer cursor on navigation links and navigation action buttons.
- 9cbf9aa: Align the bottom padding of the filter rules dialog ("排除列表" / "已移除") with its horizontal padding, add per-body rotation with varying speeds and directions for planets and comets in the universe map, and silently follow local file moves/renames while running without prompting while directly marking offline or missing files unavailable.
- dbb9838: Refine video and audio preview focus states with unified inset halo styling, add keyboard playback/seek/volume/mute shortcuts for audio and capture-phase handling for media previews, and remove the macro-zoom minimum screen radius floor on Universe map planets so planets stay proportional to stars at extreme zoom-out.
- d071011: Standardize frontend Rolldown vendor code splitting into `vue-vendor` and `vue-third-party-vendor` using default recursive dependency grouping, and move the WKWebView `ScrollTimeline` guard into a synchronous `<head>` script in `index.html` so it always runs before static vendor chunks evaluate.
- 3e7e1b5: Hide and reuse the native web preview window instead of destroying it immediately on close, clearing active pages to `about:blank` and destroying the hidden window after 15 minutes of idle time.

## 0.1.4

### Patch Changes

- fbe9609: Speed up S-type and P-type planet orbits in the universe map while keeping galactic and multi-star core rotation slow, replace circular outer-belt comets with staggered high-eccentricity black-hole-focused elliptical orbits whose guide tracks appear only on hover or focus, and switch hover pause from global freezing to hierarchical partial pause so unaffected planets, systems, and comets keep orbiting.
- 16c5858: Align settings dialog cards flush with the segmented tab edges in `SettingsDialog`.
- d581c71: Close the library tag filter autocomplete popover on initial blur and position `HelpTooltip` buttons out of layout flow so they do not expand parent containers.

## 0.1.3

### Patch Changes

- 89028a1: Fix Linux theme transition crashes and local media streaming playback, and complete missing English translations across gallery views, resource context menu actions, and sync folder confirmation dialogs.
- aaa0ae8: Render the `/map` universe view full-bleed beneath a floating desktop sidebar with camera, depth-of-field, overlay, loading, and empty-state centering aligned to the unobstructed viewport, and update the `/map` navigation icon to `lucide:graph-star`.
- f944b0e: Refine Interweave `/map` visual hierarchy and collision-free orbital layout: hide permanent labels below zoom `0.28` (with smooth `0.28–0.42` fade-in), render parent-star pie-chart planet discs at macro/meso zoom and flush 2× thickened seamless outer color bands around slightly reduced thumbnails at micro zoom, apply stronger spotlight dimming to unrelated elements during hover/focus, and introduce co-orbital multi-planet packing with rendered-boundary clearance guarantees across all orbital times.
- 42e2af0: Allow pending URL imports returning HTML bot-challenge or auth-gated responses (HTTP 401/403/405/418) to enter the web favicon thumbnail pipeline, and switch the resource detail drawer action bar to an equal-width flex layout.
- 888cf67: Skip Windows cloud-only placeholder files (`FILE_ATTRIBUTE_OFFLINE`, `FILE_ATTRIBUTE_RECALL_ON_OPEN`, `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`) during background media metadata probing and fingerprint hashing so Interweave does not trigger unsolicited iCloud/OneDrive auto-downloads, and bound `HashBackfillRunner.Stop()` / `FingerprintRecorder.Stop()` waits to prevent stalled OS file I/O from freezing app quit or update restart.

## 0.1.2

### Patch Changes

- b12ea6b: While a dialog action is in progress and its cancel button is disabled (for example "确认导入", "确认找回", updating tags, replacing a resource, or confirming a moved file), pressing Escape no longer closes the dialog or cancels the pending flow.
- 8c502a9: Improve web resource favicon fetching, link import interactions, replace dialog layout, and typography scale:
  
  - Add public-host third-party favicon fallback (Google S2 and DuckDuckGo) with default placeholder filtering when direct page or `/favicon.ico` fetches are blocked (e.g. Cloudflare challenges), without leaking localhost or private hosts.
  - Fix link import dialog input/submit handling, add unified 80ms input debouncing, allow `Enter` for newlines with `Cmd/Ctrl+Enter` to submit, and align the paste button with the secondary pill style.
  - Redesign the replace resource dialog empty preview to fill remaining vertical space and unify the detail drawer's replace action icon.
  - Enforce a 12px minimum font size, 14px body text, and larger heading hierarchy across Interweave views.
- 453a599: Align the `/map` universe view with astrophysical cosmology and visual clarity: match trailing spiral arm rotation (`-0.008 rad/s`), stagger planetary orbital speeds with protoplanetary disk spin directions and ~10% retrograde capture, differentiate outer comet rings with differential rotation and physical tail angles, scale spiral arm glow bands proportionally with zoom, remove the redundant top depth scrim, add multi-star barycenter mutual rotation (`core_angular_speed`), and apply Kepler's 2nd law orbital velocity variation on eccentric S-type ellipses.
- 89cd483: Fix Windows quit and install-and-restart hangs by bounding `nativeWorkerPool.Close(<=0)`, `MFShutdown`, and Windows TaskDialog dismissal waits, logging updater subcommand errors and slow shutdown stages to `interweave.log`, and normalizing Windows drive-letter `cache.db` SQLite URIs (`file:///C:/...`).
- cdcc8b3: Remove `@vitejs/plugin-legacy` from the frontend build to drop the unused `polyfills-*.js` chunk (~21.5 KB gzip) and reduce production bundling time.

## 0.1.1

### Patch Changes

- bfb12c0: Fix static SPA 404 redirect probing for metadata and favicons, prevent long-text overflow across variable text views, stop prefilling old resource in ReplaceResourceDialog, and simplify web preview to a single reusable native Wails window with full cleanup of legacy multi-tab browser code.

## 0.1.0

### Minor Changes

- f5e2646: Add cross-type resource source replacement (`file` ↔ `url`) with global `(type, location)` uniqueness enforcement and conflict takeover/skip flows, unify UI copy from "网页链接" to "网络链接", and polish preview drawer loading overlays and empty-source detail cards.
- a66567a: Center preview empty states, fix rename title flash, support resource list arrow navigation and gallery card hover focus, replace copy with download action for URL resources, and migrate backend i18n to go-i18n/v2.
- cf7db62: Add a standalone single-instance cross-platform mini-browser web preview window (macOS WKWebView, Windows WebView2, Linux WebKitGTK 6.0) with a 70px trusted Chrome bar, multi-tab state machine (up to 12 tabs with oldest inactive tab eviction), pin toggle, main-window focus/drawer/route auto-close sync, localized UI and tab context menu, and internal origin blocking.

### Patch Changes

- 0a4a2d7: Fix cold-start locale bootstrap deadlock, unify WUI design tokens and typography scale, refine gallery badges, map depth-of-field error guarding, reduced-motion handling, dialog layouts, and slim the runtime Shiki highlight bundle.
- f35fb38: Update Interweave navigation, map motion toggle, and image fallback icons to Iconify, and redesign the Gallery advanced filter drawer as an iOS-styled bottom sheet on mobile.
- 6f9b1d2: Stop background audio/video playback immediately when closing or switching preview items, infer missing file extensions for extensionless remote downloads, cache webpage favicon thumbnails (including pure-Go ICO decoding), and polish menu max-height, shortcut hint sizing, segmented active accent color, and theme-adaptive preview loading states.
- d75605e: Fix remote video thumbnail loading behind system/TUN Fake-IP proxies and multi-hop signed CDNs, prevent semaphore queue-wait timeouts on concurrent video bursts, and keep transient 403/timeout failures out of persistent negative cache.
- b5140b5: Fix Interweave web preview close crash, remote video download extension/playback, and demo codeblock glass darkening; add real-time download progress, platform-aware menu shortcuts, map/gallery/drawer icons, unified blue focus ring, and a redesigned Replace Resource dialog with editable autosize textareas, preview-lease thumbnails, inline rename/tag editing, and conflict takeover.
- e207b4f: Preserve trailing slashes when normalizing and inspecting HTTP(S) resource URLs, avoid false-positive SSRF blocks on locally proxied non-private DNS addresses, and open external web-page resources in a dedicated native preview window instead of an embedded iframe.
- a77ff08: Clean up `@greypan/web-ui` consumer styling in Interweave: align `AppLayout` page surface with `--wui-color-page`, migrate dialog padding and `RestoreDialog` / `DetailDrawer` overrides to public tokens, replace `AppNav` divider misuse with a native separator, and remove redundant default attributes and overrides.
- ab70269: Switch `@greypan/web-ui` imperative API imports (`toast`, `imagePreview`) to component subpath imports to remove unused component registrations from the main bundle.
