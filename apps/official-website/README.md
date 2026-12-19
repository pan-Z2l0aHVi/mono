# Official Website (@greypan/official-website)

Official product website hub, deployed to GitHub Pages under `/mono/official-website/`.

## Routes

- `/` → redirects to `/interweave` (currently the only product sub-route)
- `/interweave` → [Interweave](../interweave) product landing page
- Routes are file-based under `src/pages/**` via `@tanstack/router-plugin`; do not hand-edit `src/routeTree.gen.ts`.

## Overview

- Built with TypeScript, React 19, TanStack Router, Vite+, Tailwind CSS v4, `wuchale` (`@wuchale/jsx`), `@greypan/web-ui`, and `@greypan/app-scrollbars`.
- System-following dark/light theme (`prefers-color-scheme`) with persisted manual toggle, plus browser-detected `zh-CN` / `en` localization.
- Embeds [`@greypan/interweave-demo`](../interweave-demo) directly via a resizable macOS-framed `<iframe>` (`400 × 600` minimum, matching the desktop app) with live `postMessage` (`interweave-demo:settings`) theme and language synchronization.
- Fetches the latest `interweave/v*` release metadata and installers (macOS `.dmg`, Windows `.exe`) from the GitHub Releases API at runtime with graceful fallback to the Releases page.

## Scripts

```bash
# Recommended: Turborepo ensures @greypan/interweave-demo#build is cached/ready, then mounts it at /mono/interweave-demo/
pnpm dev:official-website

# Optional: point the iframe at a live interweave-demo dev server instead
VITE_INTERWEAVE_DEMO_URL=http://localhost:5174 pnpm dev:official-website

pnpm exec turbo build --filter=@greypan/official-website
pnpm exec turbo test --filter=@greypan/official-website
```
