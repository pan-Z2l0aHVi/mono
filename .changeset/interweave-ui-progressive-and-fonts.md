---
'@greypan/interweave': minor
---

- Add reusable three-layer progressive image loading (`cached` -> `fit` -> `main`) with session-level LRU thumbnail caching, normalized URL deduplication, per-layer `crossorigin`, and shared `useDelayedLoading` anti-flicker behavior across preview drawer, library, gallery, and extensions views.
- Add persisted `uiFontSize` (default `14px`, `12-18px`) and `codeFontSize` (default `12px`, `10-20px`) settings in Go `backend/settings`, Wails bindings, and the Appearance settings tab; unify monospace preview typography (`preview-code`, `preview-markdown` code blocks, and plain text) onto `--interweave-code-font-size`.
- Fix Markdown and code Shiki syntax highlighting in browser builds by defining `process.env.VSCODE_TEXTMATE_DEBUG` as `false` and render `fallbackText` when Markdown parsing fails.
- Polish settings subpages (shared back button, fixed header height, `coolicons:folder-open-duocolor` empty icon, aligned accent color row), advanced filter labels (`标签匹配` / `只看无标签`), map header alignment and `canFitView` initial state, detail drawer note textarea hover state, `boxicons:file` source icons, and extension center UI (empty state, `更新全部`, `导入扩展`, responsive grid, default cursor, no icon shadow, updated copy, and builtin `code-editor` mock entry).
