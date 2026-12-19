# Interweave Demo (@greypan/interweave-demo)

Standalone interactive web demo for [`apps/interweave`](../interweave), built for static deployment on GitHub Pages and `<iframe>` embedding.

**Live Demo:** [Interweave Demo](https://pan-z2l0ahvi.github.io/mono/interweave-demo/) · **Official Website:** [Interweave](https://pan-z2l0ahvi.github.io/mono/official-website/interweave)

## Overview

- Reuses `apps/interweave/frontend/src` directly at build time with zero writes to `apps/interweave/frontend/`.
- Replaces Wails desktop runtime services (`@/services/library`, `@/services/settings`, `@/services/runtime`, `@/services/menu`, `@wailsio/runtime`, and Go `bindings/*`) with pure browser in-memory implementations and silent no-op stubs.
- Ships curated lightweight local sample media (`public/samples/`) and a deterministic TypeScript universe layout generator (`src/data/map-layout.ts`) so `/library`, `/gallery`, `/map`, and preview drawers work offline without Go or Wails.
- Supports initial theme and language synchronization via query string (`?theme=light|dark&lang=zh-CN|en`) and `postMessage` (`{ type: 'interweave-demo:settings', theme, lang }`).

## Scripts

```bash
pnpm dev:interweave-demo
pnpm exec turbo build --filter=@greypan/interweave-demo
pnpm exec turbo test --filter=@greypan/interweave-demo
```
