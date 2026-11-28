# @greypan/interweave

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
