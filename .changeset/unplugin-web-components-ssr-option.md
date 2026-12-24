---
'@greypan/unplugin-web-components': minor
---

Add an optional `ssr?: boolean` option (defaulting to `true` to preserve existing behavior). When set to `false`, component auto-import injection is skipped for Vite SSR environments (both Vite 6+ `environment.config.consumer === 'server'` and Vite 5 `options.ssr === true`) and Webpack pure-Node targets (`node`, `async-node`, and versioned variants, while preserving injection for `web`, `false`, and `node-webkit`).
