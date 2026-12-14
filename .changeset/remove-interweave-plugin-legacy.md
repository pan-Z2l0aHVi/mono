---
'@greypan/interweave': patch
---

Remove `@vitejs/plugin-legacy` from the frontend build to drop the unused `polyfills-*.js` chunk (~21.5 KB gzip) and reduce production bundling time.
