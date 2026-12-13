# @greypan/interweave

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
