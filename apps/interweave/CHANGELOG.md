# @greypan/interweave

## 0.6.0

### Minor Changes

- 5b8d305: Add incremental core library primitives for extension ingestion, resource origin and scope tracking, scoped protected tags, post-commit lifecycle hooks, and optional `extensionId` filtering in library search and MCP `library_search_resources` while keeping existing RSS behavior unchanged.
- a5a60c1: Add the subprocess NDJSON JSON-RPC backend runtime for extensions, `HostLibraryAPI` facade, SSRF-safe controlled outbound fetching (`ExtensionFetcher`), dynamic MCP tool bridging with JSON Schema pre-compilation and namespace isolation, dedicated `extensions:custom-event` Wails event channel, `Service.Invoke` string JSON contract, `ExtraProtectedDirs` support, dynamic library extension settings slots, and quick-open settings navigation from the extension detail drawer and MCP `ui_navigate`.
- b290540: BREAKING: upgrade extension host to Manifest v1, remove the `builtin-components.ts` static loader and `builtin:` pseudo-entry protocol, stop bundling built-in editor assets into the main frontend, and fix `import.go` backend binary path validation/permissions, `assets.go` module access control, `transformIndexHtml` importmap placement, and relative `base: './'` dynamic `import()` resolution in `interweave-demo`.

### Patch Changes

- ac98197: Refine the `AI 筛选` filter chip into an Apple Siri-inspired liquid fluid style aligned with `TagPill` typography and height, using three-layer GPU-composited radial glow waves and bare muted result counts.
- 620753c: Hide non-batch resource context menu items in multi-select mode, group batch tag actions under a `标签` submenu (`批量添加` / `批量移除`) with the `lucide:tag-cog` icon, and read macOS global `AppleLanguages` before POSIX env vars so `System Default` locale resolves accurately in dev and packaged builds.
- 3d96a60: Remove hover and active `background-color` and text `color` transitions across resource rows, extension cards, upload dropzones, settings entries, RSS feed rows, map search candidates, map focus pill, and Windows title bar buttons so interactive states switch instantaneously.
- 5f3f4a6: Fix the frontend MCP UI command event guard (`isUIFilterCommandEvent`) so `ui_navigate`, `ui_open_drawer`, and `ui_close_drawer` commands are accepted and executed instead of being silently dropped.
- b67d5e3: Fix non-navigation interactive controls incorrectly showing a pointer cursor instead of the default cursor (retaining pointer cursor only for navigation and external-link actions).
- 20c3b67: Optimize Interweave library and gallery scroll hotpaths: remove scroll-time DOM geometry measurement and lazily bind edit-mode scroll clamping, switch list row checked lookups to O(1) `Set.has`, deduplicate gallery masonry scroll signals, apply `contain: layout style` to list rows and gallery cards, trailing-throttle page scroll position recording with synchronous leave flush, and skip ResizeObserver/DOM reads for fixed-size thumbnails.
- 9912282: Optimize shared library and gallery store reactivity, indexing, and search debouncing for 100k-scale collections (shallow-reactive resource store, lazy WeakMap search/sort key cache with shared `Intl.Collator`, single-pass derived facets, and 120ms debounced search input).

## 0.5.0

### Minor Changes

- 247195a: Support batch adding and removing tags from the resource list and gallery card context menus in multi-select mode.
- 260f463: Align Interweave MCP with all backend batch APIs, core non-batch capabilities, and GUI navigation/drawer controls (`ui_navigate`, `ui_open_drawer`, `ui_close_drawer`, and expanded `ui_get_view_state`).

### Patch Changes

- 4469da5: Allow collapsing and expanding the tag selection panel from the advanced filter drawer header, and redesign the AI filter chip with a distinct gradient AI badge separated from the filter condition plus animated halo, ripples, sheen, and sparkle effects that respect reduced motion and forced colors.
- 8d5053c: Guard `mcpUIViewBridge.dispatch` against overwriting already-ACKed frontend state, guard map detail rename after async open, and remove redundant `openWebPreview` and `navigateSettings` leftovers.
- c485ecb: Replace the MonoDigits DOM splitting and manual monospace overrides with a bundled digit-only `@font-face` subset (`unicode-range`), and apply the same digit font to star-map Canvas labels.
- 83c2d7e: Polish empty-state copy and controls across Library, Gallery, Extensions, Restore Dialog, and RSS Subscriptions settings, move the import format hint in the Add Dialog into a header `HelpTooltip`, and remove the top quick-action "Replace resource" button from the Detail Drawer.
- d4de8ff: Switch the bundled Interweave Digits subset from JetBrains Mono to Geist Mono and ship its OFL license.
- b83ab6c: Pass the stored image `width` and `height` from the library row to the image preview so thumbnail placeholders and full images keep the same rendered size while loading.
- 48b793e: Consolidate `mcpUIViewBridge` command dispatching into a single internal `dispatch` helper and ensure `OpenDrawer` optimistically closes `Settings.Open` to match the frontend state machine.
- 4b76fed: Upgrade macOS native video thumbnail track loading to the modern asynchronous `AVAsset.loadTracksWithMediaType:completionHandler:` API to eliminate macOS 15+ deprecation warnings.
- 87cbdcb: Remove the extensions-page local focus-ring workaround (`suppressCardFocusRingId`) and align unlayered Light DOM `[data-wui-pointer-focus]:focus-visible` suppression in `global.css` so closing pointer-opened extension card context menus and detail drawers no longer flashes a focus ring.
- 4a49549: Unify resource preview, detail, and web preview drawer state, route-leave/deactivation cleanup, and MCP drawer command dispatch into a single `useResourceDrawerHost` composable across Library, Gallery, and Map pages, enforcing strict preview/detail mutual exclusion.
- 10de938: Add per-section "Restore defaults" controls to settings, batch resource delete and restore APIs with microtask-batched frontend execution, native macOS Login Items registration via SMAppService with legacy LaunchAgent migration, more varied multi-star system rotation with an optimized star-map kinematics path, and browser-kit storage for persisted gallery preferences.
- 9cf604d: Convert `SettingsDialog` to a controlled `v-model:open` / `v-model:tab` / `v-model:library-sub-page` component with `AppLayout` as the single source of truth, removing the dual-sequence navigation handshake flags and synchronous echo watchers.
- b37dac1: Switch the settings dialog "恢复默认" buttons to left-aligned grey `web-ui-button` (`variant="ghost"`) inside the white card container, rename the advanced filter drawer tag section copy to "标签筛选" and "仅筛选无标签", and nest the untagged toggle inside the collapsible tag filter card while collapsing only the inner tag selection controls when untagged-only is enabled.
- a37fa15: Rename Appearance resource font-size labels to "文字大小" (Text Size) and "代码大小" (Code Size), narrow both `web-ui-input-number` controls to `120px`, and move the "恢复默认" reset icon from `prefix` to `suffix` on both General and Appearance tabs.
- 20f5f8c: Render the Settings dialog bottom "Restore defaults" button directly as a ghost button with `fluent:arrow-reset-20-filled` prefix icon (removing the outer card wrapper), and merge video thumbnail random-frame capture into the renamed "资源" (Resources) group in the Appearance tab.
- 2784687: Halve the interweave starmap galactic spiral arm rotation speed (`-0.025` to `-0.0125` rad/s) and increase per-star angular speed differentiation within multi-star systems by raising inner cluster speeds and linear speed budgets, preserving node speed jitter under linear caps, assigning independent clockwise/counter-clockwise spin directions to inner clusters, and enhancing leaf star tangential/radial wobble without regressing 10k-scale layout or per-frame kinematics performance.

## 0.4.0

### Minor Changes

- ad29d0c: Add an independent, composable, ephemeral AI Filter (`AI 筛选`) driven by external agents via MCP:
  
  - Extend the MCP UI filter contract (`library_filter_resources`, `library_get_view_state`, `library_set_view_state`) and Go search/bridge services with an in-memory `aiFilter` payload (`resourceIds`, optional `label` / `description`, and intrinsic `useAIOrder`) without writing temporary tags to SQLite or affecting the Map (`星图`).
  - Share the same filtering and sorting core (`resource-filter.ts`) across Resource Library and Gallery: Gallery pre-filters renderable available media first, then intersects with `aiFilter` and structured filters.
  - Display a closable `AI 筛选` pill chip in `ResourceFilterPanel` with result count and tooltip; selecting any deterministic sort or direction switches off `useAIOrder` while keeping `aiFilter` active.
  - Regenerate Wails bindings and update `zh-CN` / `en` i18n catalogs and unit tests.
- b2276d6: Rework the star map (`星图`) with hierarchical multi-star systems and LCA-anchored shared planets:
  
  - Replace force-directed star clusters with a deterministic balanced binary hierarchy: sibling subtrees orbit their mass-weighted barycenter at a shared angular velocity, producing compact tidal clusters instead of sponge-like scatters while keeping the 1x–20x planet orbital speed spread.
  - Anchor P-type (circumbinary/shared) planets at the lowest common ancestor node of their tags and S-type planets at their host star, with parent-before-child recursive evaluation, ancestor-chain pause propagation, and phase-continuous topology transitions.
  - Optimize the 10k-body path: pooled kinematics buffers, batched star/planet draw calls at macro/micro LOD, screen-space grid label collision with cached text measurement, dynamic AABB tree for comet clearance, and linearized high-fan-in tag co-occurrence edges.
- 27600c1: Add the built-in CodeMirror 6 code editor extension (`builtin.code-editor`, `@greypan/interweave-ext-code-editor`) covering all 43 extensions from `CODE_LANGUAGE_BY_EXTENSION` with lazy-loaded language chunks, host theme adaptation, IME-safe editing, debounced auto-save, optimistic-lock conflict reload, read-only salvage state, undo/redo/revert controls, and `flush()` support.
- 3ba27da: Redesign the Extensions Center around a two-state Installed / Uninstalled model with compact single-row glass cards (borderless icon, localized name, one-line summary, rightmost Install/Uninstall button), larger card spacing, an Apple-native right-side Extension Detail Drawer (bottom drawer on mobile) displaying full description, collapsible format capabilities, metadata, and actions, plus manifest `summary`/`locales` i18n support and on-demand builtin extension download from GitHub Releases (`pan-Z2l0aHVi/mono`).
- b70cf37: Extract `builtin.document-editor` into standalone workspace package `@greypan/interweave-ext-text-editor`, expose host shared runtime modules (`vue`, `@greypan/web-ui`, `@greypan/web-ui/icons`, `@greypan/interweave-extension-sdk`) via `<script type="importmap">`, and harden `ExtensionSlot` with `flush()` timeout handling and session-scoped `host.ui.reportError()`.
- 545d667: Add builtin extension update checking and atomic in-place upgrades in Interweave: fetch `https://cdn.greypan.com/extensions/index.json` first with automatic GitHub Releases API fallback (including download/checksum fallback), preserve existing enabled/disabled state, silently check on opening the Extensions Center, show update buttons on builtin cards and the detail drawer only when an update is available, protect unsaved edits with a confirmation dialog, and hide all update entries for third-party extensions.
- 557cad1: Add the Extensions Center architecture with dual Wails services (`extensions.Service` and `extensions.HostService`), dynamic framework-agnostic ES module slot loading, preview drawer takeover with unsaved-edit guards and read-only salvage mode, and the built-in Document Editor extension (`builtin.document-editor`) for plain text and Markdown files.
- f81bbbc: Remove duplicate source, resource kind, and availability status chips from the resource filter panel (already shown in the top filter controls), and add local `.zip` extension package import in the Extensions Center with security validation, builtin ID collision blocking, third-party overwrite confirmation, and toast feedback.
- 7510f77: Refine Library settings subpages, the advanced filter drawer, and multi-select ingestion-origin filtering.
  
  - Library settings subpages: use an inline title-bar back button (re-clicking the active Library tab also returns), keep RSS and sync-folder bottom actions fixed with disabled-aware add/remove icon buttons, confine list scrolling to the card, and switch the RSS empty state to the `iconaut:rss-duotone` icon.
  - Advanced filter drawer: replace the tag combobox and right-click exclusion with a search input filtering the tag cloud, toggle tags with `web-ui-button` chips (`ghost` / `secondary`, danger + line-through for exclusion) and move the include/exclude switch above the cloud; show `web-ui-empty` when no tags match; render ingestion-origin and format filters as horizontal `web-ui-checkbox-group`s with the ingestion-origin card before the format card, drop the format section's `已选 N` count, and use plain `交集` / `并集` labels for tag matching.
  - Ingestion-origin filter: remove the "all" option and make `manual` / `sync_folder` / `rss` multi-select with union (OR) semantics; drop the duplicated section-header summary and remove the "关键词" prefix from the search Chip.
  - Filter chips: prefix selected format chips with a muted `格式` label, and drop background transitions on tag pills so visual state changes are immediate.
  - Drawer spacing: remove trailing extra bottom padding from the advanced filter drawer and extension detail drawer, and tighten the last card spacing when an extension is not installed.
  - Backend/MCP: add backward-compatible `origins` arrays (merged and deduplicated with `origin`) to search queries, UI filter criteria and state DTOs, `library_search_resources`, `ui_apply_filter`, and `ui_get_view_state`; storage applies OR semantics for multi-origin filters.
- bb7bba3: Refactor the built-in plain-text editor extension into a lazy-loaded Vue SFC powered by `@vueuse/core` `useRefHistory`, narrow its scope to plain-text formats (excluding Markdown and source code), remove the read/edit mode toggle and manual save button in favor of immediate debounced auto-save, and add Undo, Redo, and Revert-to-initial controls.
- dbb5ae3: Internalize raw text editing for text, Markdown, and source files into the preview drawer, upgrade extension center multi-select import and package size and logo handling, and use the page surface color for document preview drawers.
- 4af1dad: Integrate the built-in rich-text Markdown editor extension (`builtin.rich-text-editor`) into Interweave for visual `.md` editing.
- 73e2555: Add RSS, Atom, and JSON Feed subscription auto-ingestion with subscription-level protected tags and an orthogonal ingestion-origin filter.
  
  - Add SQLite companion tables (`rss_feeds`, `rss_item_links`, `rss_item_tombstones`, `rss_resource_meta`, `protected_tags`) while keeping `sources.type` strictly `'file' | 'url'`.
  - Implement SSRF-safe feed fetching and parsing (`gofeed/v2`), 1:1 item-to-resource mapping preferring media enclosures (`video > audio > image`) with link fallback, conditional GET (`ETag` / `Last-Modified` / `304`), backoff with `Retry-After`, initial backfill cap, and tombstones for deleted items.
  - Enforce readonly protection for RSS subscription tags across user and MCP tag mutation flows, with locked tag pills and an isolated readonly section in `EditTagsDialog`.
  - Upgrade the Settings dialog Library tab to a two-level drill-down (Auto-Sync Folders and RSS Subscriptions) with feed preview, add, enable/pause, manual refresh, and unsubscribe dialogs.
  - Add an orthogonal Ingestion Origin (`all` / `manual` / `sync_folder` / `rss`) filter in the advanced filter drawer, library/gallery stores, and MCP `library_search_resources` / `ui_*` tools, alongside new MCP `rss_*` management tools.
- 1ebf19d: - Add reusable three-layer progressive image loading (`cached` -> `fit` -> `main`) with session-level LRU thumbnail caching, normalized URL deduplication, per-layer `crossorigin`, and shared `useDelayedLoading` anti-flicker behavior across preview drawer, library, gallery, and extensions views.
  - Add persisted `uiFontSize` (default `14px`, `12-18px`) and `codeFontSize` (default `12px`, `12-18px`) settings in Go `backend/settings`, Wails bindings, and the Appearance settings tab; apply `--interweave-text-font-size` to plain text / Markdown body typography and `--interweave-code-font-size` to `preview-code` and Markdown code blocks.
  - Fix Markdown and code Shiki syntax highlighting in browser builds by defining `process.env.VSCODE_TEXTMATE_DEBUG` as `false` and render `fallbackText` when Markdown parsing fails.
  - Polish settings subpages (shared back button, fixed header height, `coolicons:folder-open-duocolor` empty icon, aligned accent color row), advanced filter labels (`标签匹配` / `只看无标签`), map header alignment and `canFitView` initial state, detail drawer note textarea hover state, `boxicons:file` source icons, and extension center UI (empty state, `更新全部`, `导入扩展`, responsive grid, default cursor, no icon shadow, updated copy, and builtin `code-editor` mock entry).

### Patch Changes

- 61e77c2: Converge inner multi-star cluster angular speeds toward 2-star systems by anchoring hierarchy speeds bottom-up on subtree height with geometric per-level linear-velocity decay, removing global damping that slowed inner stars in larger systems.
- b682e77: Converge multi-star hierarchy rotation speeds with two-stage linear velocity damping so peak leaf star speed stays within 110 wu/s as connected star counts grow
- 8ef0c4e: - Integrate the internal `@greypan/http` client foundation into the desktop frontend (`QueryClient` now uses `createAppQueryClientConfig` with normalized `AppHttpError` handling and up to 2 retries for transient failures; route intent prefetch keeps `retry: false` and `silentError: true`; lazy `services/api` client setup added).
- b4f8b07: Add an 80px lowest thumbnail size tier so small list thumbnails serve sharper, smaller assets instead of rounding up to 160px.
- 8674ec5: Align the empty-state `"全部类型"` placeholder text color of the resource kind multi-select filter with adjacent filter selects in the resource filter panel.
- 2991375: Calm inner star angular velocities in hierarchical multi-star map layouts by reducing `hierarchyDepthContrast` (2.2 -> 1.15) and capping `hierarchyMaxNodeOmega` (6.0 -> 0.55 rad/s) so deep inner clusters stay slower than inner planets.
- 2fdea28: Optimize asset serving, thumbnail caching, and file watcher hot paths: share loopback HTTP server lifecycle and pooled streaming copy buffers, use O(1) SHA-256 range proxy session lookup, unify thumbnail inflight deduplication into a generic flight group, switch cache index hot maps to 20%-evicting LRU caches, replace unbounded per-source locks with 64-stripe mutexes, and eliminate watcher lock nesting while bounding recent create tracking.
- 29fdcc6: Add a "转换到本地文件" action to resource context menus and the detail drawer action bar for healthy direct-link URL resources (excluding web pages), downloading the file to a user-chosen path with live progress, converting the resource source to the saved local file path, wrapping the detail action bar at up to 3 buttons per row, and reusing the global replace-resource conflict dialog when the destination path is already owned by another resource.
- 2ffe2b3: Prevent dialog content, header, button label, and preview thumbnails from jumping during close animations in `SettingsDialog`, `RestoreDialog`, `ReplaceResourceDialog`, and `SyncFoldersExclusionsDialog`.
- 5639108: Refine Interweave drawer headers and narrow-viewport filter copy:
  
  - Move `ResourceAdvancedFilterDrawer` and `DetailDrawer` titles into `web-ui-drawer`'s native `slot="header"` so headers remain fixed during content scroll and participate in mobile bottom-sheet drag-to-close gestures.
  - Shorten English tag match mode labels in `en.po` from `Match all (AND)` / `Match any (OR)` to `All (AND)` / `Any (OR)` to prevent row wrapping at 360px width.
- cea37db: Polish the plain-text editor extension UI (icon-only undo/redo button group, stable non-jumping auto-save status, inherited preview drawer background, reset icon for revert, and accent caret driven by the new `ExtensionHost.ui.theme` capability), list all supported plain-text extensions in the manifest description, and refine the Extensions Center with header back/forward navigation, the unified extension icon, and an Apple-style Large Title.
- 7233400: Redesign resource fallback icon container colors using solid Apple System Colors with crisp white glyphs across all eight resource kinds, align the map engine kind palette, keep failed fallback icons at full opacity, and switch thumbnail surfaces to neutral once real thumbnails or favicons load.
- d7aecfd: Reorder the filter bar dropdowns to type, status, and source, unify untagged and tag-exclusion filter copy, remove the redundant source section from the advanced filter drawer, fix stale availability status for inaccessible remote video/media URLs with deterministic 404/410 writeback and playback-error re-probing, and align gallery card fallback video icons and sizes with audio cards.
- 9bacaa1: Unify Resource Library and Gallery filter panels and advanced filter drawers:
  
  - Add a collapsible filter panel toggle button to Gallery toolbar (`ui.galleryFilterOpen` persisted, `CommandToggleFilterBar` enabled on `/gallery`) while keeping Gallery media kind tabs (`image` / `video` / `audio`) in the top segmented control.
  - Replace Resource Library's single-select kind dropdown and exposed tag combobox with a multi-select resource kind picker (`web-ui-multi-select`), consolidating tag filtering into the shared Advanced Filter Drawer while preserving the availability filter.
  - Unify sort options across Library and Gallery (adding `tagName` sorting to Gallery and Go MCP) and extend the Go MCP filter contract with multi-select `kinds` (backward-compatible with `kind`).
  - Switch all `<web-ui-segmented>` controls inside Advanced Filter Drawer cards to `variant="raised"`.
- 0de2920: Consolidate media sniffing, ISOBMFF validation, and ICO decoding into internal/formatprobe with streaming container parsers, and optimize remote outbound HTTP pooling, bounded DNS caching, redirect header sanitization, and priority-preserving parallel favicon probing.
- 244f05c: Scale gallery card loading and video buffering spinners dynamically with the rendered cover container's short edge across view size changes and window resizes.
- 475c437: Optimize Interweave host, MCP middleware, extension asset serving, and system proxy hot paths: compact serial dock dispatcher queue, parallelize independent shutdown stages, split web preview pure policy helpers, add lock-free snapshot fast-path for Linux gsettings proxy cache hits, add bounded LRU cache and ETag/304 responses for non-JS extension assets under ADR-0020, and pool MCP request body buffers with lightweight request ID parsing.
- 89124a7: Pass existing `thumbnailUrl` values as `placeholder` to `imagePreview` in replace, restore, library, and add dialogs.
- b736222: Disable Library and Gallery Select buttons when empty, auto-exit multi-select when the list becomes empty and on Escape, eliminate orphan dot separators on wrapped ResourceRow metadata, and paint the opaque dark starfield background on empty/loading Map views.
- 4ee5c61: Apply the star map's dark theme and starfield background only when the canvas has data, so empty and loading Map states inherit the global light/dark theme instead of rendering dark surfaces in light mode.
- 60e59ed: Expose the star-map layout engine through a `js/wasm` command so the browser demo evaluates the same `ComputeUniverse` implementation as the desktop app instead of maintaining a TypeScript port, and refine hierarchical star-map rendering with orbit rings, focus-aware barycenter guides, depth-contrasted angular speeds, and prototype-aligned star sizing.
- 91df303: Replace per-read goroutine, channel, and timer allocation in the updater installer downloader with a single idle timer and context cancellation hook closing the response body, throttle native download progress callbacks to 60ms inside `progressWriter`, copy pooled MCP request body buffers before attaching them to `r.Body`, and add ETag cache invalidation coverage for modified static extension SVG assets.
- 61bf914: Use the `box` variant for `web-ui-spinner` loading indicators in the resource preview drawer so spinners remain clearly visible over images and media surfaces.
- e304b0a: Protect read-only local files from silent overwrite in the extension host and preview drawer, skip unsupported OS icon IPC calls on Linux, fall back to desktop text reading with clear empty-file and inactive-extension guidance, and prevent media preview from auto-focusing the player container on mouse open.
- 862f0ea: Enable progressive rendering and persistent disk-backed caching for remote URL image previews in the preview drawer:
  
  - Stream remote image previews through the Go asset handler with a bounded disk LRU cache (`512 MiB` high-water / `435 MiB` low-water / `50 MiB` single-file cap), permanent cache reuse across sessions, automatic invalidation on source URL replacement or deletion, and explicit `?refresh=1` manual reload via the preview drawer menu.
  - Remove the opaque loading scrim and keep the cached thumbnail visible underneath while the full image streams in progressively, unmounting the thumbnail on load and shrinking the centered loading spinner.
  - Decouple remote URL image preview state from `resource.updatedAt` mutations so unrelated metadata edits no longer tear down loaded images.
- 62cd832: Record tombstones for historical RSS items truncated by `initialLimit` on the first successful poll so subsequent non-`304` incremental refreshes do not backfill skipped items.
- 9721d53: Fix cold-start i18n flash and timeout fallback, enable vertical scrolling in Settings dialog after expanding MCP, unify English Settings headings and Library descriptions, and disable "Update all" when no built-in extensions are installed.
- b9d2005: Refine accent color swatches in the desktop settings dialog to 18px circles with 10px spacing and non-overlapping `-inset-1` radio hit targets.
- 4c6e3fc: Optimize Interweave SQLite storage, file path indexing, and concurrent library operations:
  
  - Configure SQLite WAL connection pragmas (`synchronous(NORMAL)`, `temp_store(MEMORY)`, bounded `cache_size`, `journal_size_limit`, `_txlock=immediate`), cap `MaxOpenConns`, add missing hot-path indexes, and drop redundant `idx_taggings_resource_id`.
  - Add bounded chunked `IN (...)` query helpers across storage stores, single-transaction `DeleteExcept`, and `WithReadTx` snapshots for map/search reads.
  - Introduce operation-scoped `filePathIndex` with directory-level symlink caching to eliminate repeated path resolution and full-table scans during sync moves and conflict checks.
  - Parallelize `CreateResourcesBounded` media probing and `FingerprintRecorder` backfill stat/hashing, eliminate N+1 queries across sync/recovery/backfill paths, and fix the `batchID` cancellation entry race in `ResourceService`.
- 4d5ce8d: Replace confirmation dialogs for single/batch resource deletion and manual sync exclusion removal with a 5-second undoable toast and global `Cmd/Ctrl+Z` shortcut.
- fb835bf: Switch the advanced filter count to a `web-ui-badge` without accent text/icon coloring, style the AI filter chip with a colorful star icon and rainbow gradient text/border on a secondary background, swap the gallery card-size selector and selection toggle order, replace the sidebar Extensions icon with `lucidePuzzle`, remove the Extensions Center title icon, refine the centered C-end extension cards with larger corners and margins, add manifest `logo` support (relative path or URL) with an Apple-style SVG icon for `builtin.document-editor`, and add a placeholder "导入扩展包" button in the Extensions Center header.
- cbf053a: Polish Interweave UI across extensions center, library/gallery filter panels, detail drawer, preview drawer, and dialogs:
  
  - Extensions center: right-aligned header action with accent `lucide:package-open` icon, `.wui-glass` cards, installed/available sections with Apple-style SVG icons and iOS corner radii, bottom-right status dot + switch, context menu (`update`, `export`, `uninstall` with confirm dialog) and disabled native context menu, equal-height placeholder card, and `web-ui-progress-circle` mock install progress.
  - Filter panel & toolbar: move advanced filter before sort controls, move reset button and ordinary filter chips into the collapsible filter bar, drop redundant source/kind/availability prefixes, disable chips in selection mode, and inherit the advanced filter badge on the collapsed filter toggle.
  - Detail drawer, preview drawer & dialogs: 3-column equal-width quick actions, tag card edit button moved to header, left-aligned reset button in advanced filter drawer, refined audio focus ring, monospace code blocks and relaxed line-height in markdown preview, unified dialog padding (`20px`), cleaner placeholders, plain right-aligned importing/restoring labels, and synced `wuchale` locale catalogs.
- fe8800f: Upgrade Wails runtime and Go bindings to `v3.2.0` (`@wailsio/runtime@3.2.0`, `github.com/wailsapp/wails/v3 v3.2.0`), upgrade frontend dependencies, and guard `gallery-masonry` lane calculation against transient `NaN` widths from `@vueuse/core@15.1.0`.
- ab3f3a3: Use resource-kind-specific unavailable icons (such as `no image`, `no video`, and `no audio`) instead of `no web` for failed or unavailable non-web network links across preview states and thumbnails, and show link-specific failure descriptions in the preview drawer for URL sources.
- ae1eb63: Migrate frontend icon imports from `@greypan/web-ui/icons` to `@greypan/icons`.
- de67e0c: Defer `PLACEHOLDER_SNAPSHOT` and `PreviewSettingsRuntime` accent/zoom preset label evaluation via getters so wuchale translations resolve against the active locale instead of freezing `[i18n-404:*]` at module import time.
- eeb3b09: Align the resource list long-press click guard threshold with `CONTEXT_MENU_LONG_PRESS_MS` (`500ms`) and bind `long-press-delay` on `<web-ui-context-menu>` to the same constant, fixing slow taps (`260–499ms`) being swallowed without opening the context menu or selecting the row.
- 86f5b3f: Optimize Star Map render hot path with system-indexed culling and kinematics evaluation, memoized highlight sets, pre-baked planet shading and spin sprites, and cached circular thumbnail sprites.
- 6e3d081: Switch desktop auto-updater to fetch `interweave/latest.json` and installers from the Cloudflare R2 custom domain (`https://cdn.greypan.com`) first, with automatic GitHub Releases fallback, fail-closed SHA-256 cross-checking, and strong-ETag HTTP Range resumable downloads.
- 79f7f0f: Harden Interweave desktop updater security by enforcing fail-closed bundle and reparse-point checks on macOS and Windows and verifying detached Ed25519 signatures (`checksums.txt.sig`) for release checksums across all platforms.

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
