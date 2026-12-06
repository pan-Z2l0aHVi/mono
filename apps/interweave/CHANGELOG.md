# @greypan/interweave

## 0.2.4

### Patch Changes

- 19d7375: Add the `/gallery` media aggregation view with virtual masonry layout, video hover preview, inline audio playback, compound filtering/sorting/batch deletion, and lazy-persisted media dimensions and duration metadata in SQLite.
- 7827f82: Polish the `/gallery` page and media metadata pipeline: extract image/video dimensions and duration on ingest/sync and parallel background backfill, filter unready items without dimensions, switch header tabs to `web-ui-segmented` with `header-glow` and full-header window dragging, add a 3-tier persisted card-width selector and an advanced filter drawer entry, render borderless 18px rounded cards with a 3px inner focus highlight and 2:1 audio cards with multi-layer play ripples and draggable `.wui-glass` progress thumbs, unify single/batch card context menus, and reset selection state on route leave.

## 0.2.3

### Patch Changes

- c10023f: Automatically prune unreferenced orphan semantic tags and their corresponding tag color entries within the same write transaction when tags are detached or resources are removed, and clean up existing orphan tags on startup.
- 1c8b56b: Fall back to GitHub's `releases.atom` feed and `expanded_assets` page when `api.github.com` returns HTTP 403 or 429 rate-limit responses during update checks.
- aa84fe0: Polish map and sync folder management UI, migrate modal and settings forms to TanStack Form, add overlay scrollbars across scrollable panels with rounded-corner axis padding, and lift the file-moved confirmation dialog.

## 0.2.2

### Patch Changes

- 7e4a8f0: Fix IPv6 URL normalization panic, MCP error/protocol handling, location canonicalization, sync folder removal reporting, and add MCP tag lifecycle tools (#784-#792).
- a4322ae: Polish library, settings, and knowledge map UI: unify "资源库"/"资源" wording and "源码" filter label, update navigation and map control icons, align accent preset to `#0088fe`, enable audio cover thumbnail previews in import/restore/preview drawers, fix drawer scrolling and context menu alignment, and serialize concurrent settings updates.

## 0.2.1

### Patch Changes

- b98ddb3: Preserve links on Markdown images in previews.
- defe50c: Sync `tabindex="0"` on horizontally overflowing Markdown table wrappers so keyboard users can focus and scroll wide tables.
- ee10181: Wrap Markdown preview tables in a horizontally scrollable container so wide tables remain readable without clipping on narrow viewports.
- 3645fb5: Load library thumbnails lazily as they approach the viewport, reducing initial media requests.

## 0.2.0

### Minor Changes

- 750b17c: Implement the relationship map page with Go concurrent deterministic force-directed layout, paginated atomic map queries, a custom 2D Canvas exploration engine, session action stack with undo/redo, stacked resource drawers, and a route-leave guard.
- ec4bc01: Extend embedded MCP server with 6-field `settings_get`, strict `settings_update` with ordered broadcast, and 4 resource-scoped OS tools (`os_open_resource`, `os_reveal_resource`, `os_set_wallpaper`, `os_get_default_app`) guarded by two-stage path validation, passive extension allowlist, Win32 STA COM / `--` safety, 32 MiB & pixel-bomb image checks, and 256 MiB LRU wallpaper cache.
- ba7c0d5: Expand embedded MCP server with 20 new domain write and sync folder tools (27 tools total), atomic core mutation APIs, real-time `library:changed` GUI synchronization, shared SSRF-safe HTTP protection, and tiered concurrency/drain hardening.
- 2c2e343: feat(interweave): add local folder auto-import & one-way sync with cross-platform recursive watchers, exclusion rules, mass-delete circuit breaker, and Settings UI; add video preview shortcuts and polish import/restore/empty-state UI
- 9469a31: Add an embedded read-only local MCP server with settings panel and tray toggle, refine settings dialogs into iOS grouped cards, redesign auto-sync folder management, unify link import/restore dialogs, and add resource list selection keyboard shortcuts.
- 06f1560: - Prioritize embedded audio metadata cover art (MP3/ID3v2, FLAC, MP4/M4A, OGG/Opus) for music thumbnails in the resource list, detail drawer, and pending import queue, falling back to system thumbnails and default icons.
  - Extract real default application and File Explorer icons on Windows for the "Open With" menu.
  - Fix thumbnails stalling in a loading state on Windows for large libraries and remove default pending thumbnail count limits.
  - Disable download controls on both `<audio>` and `<video>` elements in the preview drawer.
  - Detect runtime moves of manually added resource files and prompt users with a confirmation dialog (single or batched with checkboxes) to update file paths without renaming titles or stealing window focus, and unify batch delayed-merge confirmation for duplicate imports.
  - Add `Cmd/Ctrl + C` shortcut support for copying the focused resource in the resource list with a platform shortcut hint in the context menu.
  - Standardize delete icons across the app to `octicon:trash-16` at the default icon size.

### Patch Changes

- 0874030: Fix remaining untranslated UI strings and locale-specific formatting in English mode, including relative timestamps, list separators, context menu and preview drawer actions, link import placeholder and summary copy, restore dialog/row labels, and native file picker dialog titles.
- 038f5cc: fix(interweave): align macOS app-domain AppleLanguages with resolved locale under system preference and cover source-only unavailability in thumbnail tests
- 11ef40b: Fix relationship map drawer refresh window truncation, preserve drawer shell and defer focus reconciliation when tags disappear during stacked overlays, subscribe the map view to non-GUI `library:changed` events, and align map copy, URL probe-on-open, thumbnail backfill deduplication, and note rollback behavior with the library view.
- 9b878db: fix(interweave): unify link dialog and unavailable fallback icons, prevent scan switch shadow clipping, align detail action icons, and localize macOS system menu items
- 9507119: Refine the Interweave relationship map UI: extend the canvas behind the sticky header glow, replace the untagged resource button with scattered gray nodes, switch to flat solid-color balls with thick S-shaped cubic Bezier curves and bold borderless colored labels, align the search popover width with the input, move zoom/fit view controls into the top header, trigger `shake()` before the leave-confirmation dialog, and redesign the map resource drawer with iOS cards, a responsive 320px-min grid, default button sizing, and right-click tag editing.
- 1031cf5: Preview drawers no longer close when a control tooltip hides, image and URL previews gain glass controls with default button sizing (desktop bottom-right, mobile centered), video previews hide the download control, unavailable image thumbnails stop opening the image lightbox, the detail note placeholder copy is updated, and Open With icons render at 18px.
- 6e4b06b: Polish Interweave UI, add archive resource kind, sync exclusion management, preview more menu, and iOS-style dividers.
- 3ca6288: Move sync ownership routing, directory exclusion filtering, and media 404 circuit-breaker resolution from `backend/library/runtime.go` down into `core` with targeted `SyncStore` queries and unified `SyncFolderEvent` emission, eliminating N+1 `ActiveSyncOwnershipSnapshot` lookups and redundant event hooks.
- 2a35b2c: Decouple `media.ThumbnailStore` from `net/http` by returning opened `*ThumbnailAsset` handles (`OpenFileThumbnail`, `OpenURLThumbnail`, `OpenPendingThumbnail`, `OpenCachedThumbnail`, `GetOrBuildThumbnail`, `GetOrBuildPendingThumbnail`) while keeping offline cache CAS self-healing encapsulated inside the store and centralizing HTTP response headers and `http.ServeContent` in `media.Handler`.
- 3eb4387: Gate real-time library events during initial list loading and trigger a guarded full refresh once settled, preventing slow initial loads from overwriting newer availability or sync updates.
- af27aaa: Extract the MCP settings, status, and OS bridge adapters out of `apps/interweave/main.go` into `apps/interweave/mcp_bridge.go`, deduplicate settings snapshot projection, and add unit tests covering whitelist field mapping and error translation.
- 1259de1: Consolidate top menu state deduplication, locale awareness, snapshot materialization, and system role dispatch into a single deep menu module in `internal/shell`, slimming `backend/menu.Service` to a thin Wails RPC facade and removing duplicated menu glue from `main.go`.
- 108e89c: Remove the ad-hoc `ScheduleBackground` goroutine from `storage.DB` so the storage layer stays focused on SQLite persistence, move coalesced single-file fingerprint hashing with explicit `Stop()` lifecycle into `core.FingerprintRecorder` (drained before `db.Close()`), and deduplicate `FingerprintRecorder.Backfill` to share `runBackfillTasks`.
- 1edee8f: Consolidate Interweave desktop window lifecycle, light mode, system tray synchronization, macOS Dock visibility, and anti-orphan recovery into a single pure-Go state machine in `internal/shell`, eliminating cross-file state drift and adding race-tested lifecycle coverage.
- f55fab9: Consolidate sync folder lifecycle orchestration, retry/mass-delete recovery, and missing-root auto-recovery polling into `SyncCoordinator`, shrinking `syncwatch.Manager` to a pure worker engine and eliminating the concurrency race where auto-recovery bypassed `lifecycleMu`.
- c54dca2: Unify the Interweave Go backend library write surface across GUI and MCP entrypoints, adding concurrent location-drift protection to source refreshes, coalescing watcher index resyncs and change events for batch imports, and consistently emitting library change events across all explicit resource, source, and tag mutations.

## 0.1.0

### Minor Changes

- 81ba979: Move video and unsupported-image thumbnail generation to OS native backend APIs (macOS `AVFoundation`/`ImageIO` and pure-Go Windows `IShellItemImageFactory`) and remove the frontend offscreen `<video>` thumbnail queue:
  
  - Generate local video thumbnails and Go-unsupported image thumbnails (HEIC/AVIF) natively in Go, register WebP decoding, and unify pending/formal thumbnail extraction via file-fingerprint `singleflight` with a bounded `pending-thumbnails` cache and lock-safe commit handoff.
  - Add `GET/HEAD /pending-resource-thumbnail/<token>`, pure cache-only `HEAD` checks, strict JPEG upload validation, and versioned URL media thumbnail caching (`<sourceID>.url-<hash16>.jpg`) with stale cleanup and startup pruning across all sources.
  - Simplify `ResourceThumbnail` to render backend `<img>` thumbnails across all list and dialog surfaces without spawning offscreen `<video>` elements, and add opportunistic first-frame capture in `PreviewDrawer` for remote URL videos and native-extraction fallbacks.
- a38fe7b: Batch link import: the add-link dialog now scans pasted text and clipboard HTML anchors for every http(s) link, shows an editable preview of the extracted list, and submits them in one batch. The backend imports the batch concurrently (8 workers by default), streams per-item progress, keeps failed items in the queue for retry, and can stop the remaining items mid-run.
- 10753a9: Add full-stack internationalization (Simplified Chinese and English) with an "Interface Language" setting ("System Default", "简体中文", "English") as the first option under General settings. Switching languages updates WebView copy, localized number formatting, native macOS/Windows menus, system tray menus, and native software updater dialogs immediately without restarting.

### Patch Changes

- a2829f0: Persist desktop sidebar collapsed state, desktop sidebar width (160–320px), and library filter/sort panel open state across restarts via local storage.
- c1bd2ea: - Serve local media over a loopback HTTP server on Windows and upgrade video thumbnail capture to a 2-way concurrent viewport-first offscreen queue with a 250ms delayed loading spinner.
  - Batch resource store upserts during bulk import and recovery, preserve scanned items on stop, add batch ETA messaging, and add separate file/folder pickers on Windows.
  - Support macOS-style click-then-hover top menu switching, `Cmd/Ctrl + click` multi-selection, global referrer stripping, iframe-blocked URL fallback, mono-digit 12-hour relative timestamps, accent-colored detail actions, and a `"暂无备注"` note placeholder.
  - Generate a macOS-style continuous squircle multi-DPI `windows/icon.ico` (16–256px) and reuse it for the Windows system tray icon.
- 681a1ff: Enable Windows 11 Snap Layouts on the custom maximize button by turning on WebView2 composition hosting and declaring the button as a non-client maximize region. The experimental renderer path can be disabled with the `INTERWEAVE_DISABLE_WINDOWS_SNAP` environment variable.
- 06b3480: Fix import-dialog thumbnails disappearing in large batches and tighten the two-column workspace dialog chrome:
  
  - Raise the pending preview LRU capacity from 64 to 1024 so a full batch (historical batches reached 145 items) no longer evicts earlier preview tokens; evicted rows previously fell back to a generic icon permanently because preview preparation runs once at enqueue time.
  - Tighten the add and restore dialog chrome (`--wui-dialog-title-gap` 16→8, card top padding 20→14) so the pending-import and found column titles sit closer to the dialog top, and sync the content-height chrome constant (142→128) so the freed space becomes visible list height.
  - Tighten the first queue row's top padding to the 6px focus-ring headroom in both dialogs, and unify row action buttons at 24px so a single-line title + address text block (24 + 16 = 40px) matches the 40px thumbnail height exactly — the text block's top and bottom edges align with the thumbnail edges.
- af01095: Fix in-app update checks and remote asset fetches failing with `proxyconnect tcp: EOF` when macOS system HTTPS proxy is enabled.
- 31ecd4e: Fix text selection across the app: resource titles and metadata are selectable in browse mode, while title bars, toolbars, navigation, drag handles, and selection-mode rows stay non-selectable. Rename editors restore the native touch callout, thumbnails no longer start a native image drag, and dragging a scrollbar handle no longer starts a text selection.
- 8539e7f: Use the `hugeicons:no-internet` icon in `PreviewDrawer` empty state when a webpage blocks embedded iframe preview (`embed-blocked`).
