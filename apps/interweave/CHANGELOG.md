# @greypan/interweave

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
