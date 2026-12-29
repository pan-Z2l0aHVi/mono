---
'@greypan/icons': minor
---

Add the public `@greypan/icons/vite` dev-only subpath export (`iconsDevPlugin`, default export `iconsDevPlugin`, `withoutIconOptimizeDeps`, `rewriteIconsToVirtualModules`, `VIRTUAL_ICON_PREFIX`, `IconsDevPlugin`, `IconsDevPluginOptions`) with optional `vite >= 6.0.0` peer dependency. Rewrites static named imports into per-icon virtual modules with empty sourcemaps in Vite dev/serve mode to avoid serving full icon set modules and Vite 8 fallback inline sourcemaps, and supports an `include` option to opt specific `node_modules` files into rewriting without bypassing safety filters.
