---
'@greypan/web-ui': patch
---

Add an initial-only `web-ui-components` group (priority `15`, `minShareCount: 2`, `includeDependenciesRecursively: false`) to `webUiCodeSplittingGroups()` in `@greypan/web-ui/vite` to consolidate shared component chunks in Vite 8+ (Rolldown) builds without pulling lazy route modules into the initial bundle, and migrate README image URLs to `cdn.greypan.com`.
