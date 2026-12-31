# Interweave Demo (@greypan/interweave-demo)

Standalone interactive web demo for [`apps/interweave`](../interweave), built for static deployment on GitHub Pages and `<iframe>` embedding.

**Live Demo:** [Interweave Demo](https://greypan.com/mono/interweave-demo/) · **Official Website:** [Interweave](https://greypan.com/mono/official-website/interweave)

## Overview

- Reuses `apps/interweave/frontend/src` directly at build time with zero writes to `apps/interweave/frontend/`.
- Replaces Wails desktop runtime services (`@/services/library`, `@/services/settings`, `@/services/extensions`, `@/services/runtime`, and `@wailsio/runtime`) with pure browser implementations and silent no-op stubs, while letting upstream `services/menu/*` and generated Go `bindings/*` pass through directly via `hasWailsRuntime() === false`. The demo extensions runtime loads real builtin manifests from `apps/interweave/extensions/*/manifest.json`, serves their logos/prebuilt assets, persists installed/enabled state through `@greypan/browser-kit` storage, and reuses the upstream builtin preview components (including a demo-local alias for the rich-text editor preview entry).
- Ships curated sample media backed by Cloudflare R2 (`https://cdn.greypan.com/interweave/samples/`) and a WebAssembly build of the desktop app's Go `maplayout` (`apps/interweave/backend/library/core/maplayout`, compiled by `scripts/build-wasm.mjs` into `src/generated/maplayout.wasm`) so `/library`, `/gallery`, `/map`, and preview drawers work standalone without a Wails backend and share the exact same star-map layout algorithm as the desktop app.
- Uses Cloudflare Images WebP transforms (`width=<tier>,quality=95,format=webp`) for gallery/list thumbnails and adaptive width tiers, while detail and full-screen previews keep requesting the original R2 image URL.
- Supports initial theme and language synchronization via query string (`?theme=light|dark&lang=zh-CN|en`) and `postMessage` (`{ type: 'interweave-demo:settings', theme, lang }`).

## Scripts

Requires the repository Go toolchain (`mise install`) because the map layout WASM is built from `apps/interweave/backend/library/core/maplayout`. The `dev`, `build`, `typecheck`, and `test` package scripts rebuild it automatically; if you run a single Vite+ spec directly, run `node scripts/build-wasm.mjs` once first.

```bash
pnpm dev:interweave-demo
pnpm exec turbo build --filter=@greypan/interweave-demo
pnpm exec turbo test --filter=@greypan/interweave-demo
```
