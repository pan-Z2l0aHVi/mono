# Official Website (`@greypan/official-website`)

Standalone official product website for [Interweave](../interweave), deployed to GitHub Pages under `/mono/official-website/`.

## Overview

- Built with TypeScript, React 19, Vite+, Tailwind CSS v4, `wuchale` (`@wuchale/jsx`), and `@greypan/web-ui`.
- Dark-first cosmic visual language with full light mode parity, browser-detected `zh-CN` / `en` localization, and `localStorage` persistence.
- Embeds [`@greypan/interweave-demo`](../interweave-demo) directly via `<iframe>` across all viewports with live `postMessage` (`interweave-demo:settings`) theme and language synchronization.
- Fetches the latest `interweave/v*` release metadata and installers (macOS `.dmg`, Windows `.exe`) from the GitHub Releases API at runtime with graceful fallback to the Releases page.

## Scripts

```bash
pnpm --filter @greypan/official-website dev
pnpm exec turbo build --filter=@greypan/official-website
pnpm exec turbo test --filter=@greypan/official-website
```
