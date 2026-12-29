# @greypan/icons

[English](./README.md) | 简体中文

从全部已依赖的 `@iconify-json/*` 数据包统一转换生成的、可按需 Tree Shaking 的 `IconifyIcon` 图标数据模块，供 `@greypan/web-ui` 的 `<web-ui-icon>` 及其他兼容 Iconify 数据格式的渲染器使用。

## 安装

```bash
pnpm add @greypan/icons
```

## 使用

支持从根入口或按图标集子路径（`@greypan/icons/<set>`）导入。两者均声明 `"sideEffects": false` 且仅导出纯静态对象，构建工具会自动按单图标 Tree Shaking；大型项目推荐优先使用子路径导入，以降低 IDE 类型检查与 dev 预打包开销：

```ts
// 根入口（全量图标集）
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/icons'
// 按图标集子路径导入（推荐）
import { lucideSearch } from '@greypan/icons/lucide'
```

将导入的 `IconifyIcon` 数据对象直接传入 `<web-ui-icon>`：

```tsx
<web-ui-icon icon={lucideSearch}></web-ui-icon>
```

## Vite 开发性能优化（`@greypan/icons/vite`）

Vite dev 采用未打包 ESM，直接请求单个图标会向浏览器下发整个图标集模块（如 `fluent`、`iconmind` 等大型集合可达 10–15 MB）；在 Vite 8 下，若响应缺少显式空 sourcemap，还会触发兜底 `MagicString` 内联 sourcemap，使实际传输体积膨胀 5–6.5×。

推荐在 Vite 项目中接入零额外运行时依赖的 `@greypan/icons/vite`（需 `vite >= 6.0.0`，仅 `apply: 'serve'` 生效，生产构建仍由 Rolldown/Rollup 原生 Tree Shaking 裁剪）：

```ts
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: {
    // 移除 @greypan/icons 相关条目，避免 Vite 预打包整集图标
    include: [...withoutIconOptimizeDeps(webUiOptimizeDeps)]
  },
  plugins: [iconsDevPlugin()]
})
```

- `iconsDevPlugin({ setsDir?, root?, include? })` 将 `@greypan/icons` 与 `@greypan/icons/<set>` 静态命名导入改写为单图标虚拟模块，并返回 `{ map: { mappings: '' } }` 短路 Vite 8 兜底 sourcemap。
- `withoutIconOptimizeDeps(entries)` 用于从 `optimizeDeps.include` 中剔除 `@greypan/icons` 及 `@greypan/icons/*` 条目。
- `include` 仅覆盖默认的 `node_modules` 跳过判定，不会绕过 `\0`、`?raw`/`?url`/`?worker`、扩展名、包 `dist/` 或 `setsDir` 安全防护。
- Webpack 开发模式本身会打包，无需接入该插件。

## 新增图标集

1. 在 `packages/icons/package.json` 的 `devDependencies` 中添加 `@iconify-json/<set>`（通过工作区 `catalog:`）。
2. 运行 `pnpm exec turbo build --filter=@greypan/icons` 生成 `dist/sets/<set>.{js,d.ts}` 与 `dist/index.{js,d.ts}`。

## 相关包

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — 按标签自动按需导入 Web Components 的 Vite/Webpack 插件。
- [`@greypan/interweave-extension-sdk`](https://www.npmjs.com/package/@greypan/interweave-extension-sdk) — Interweave 扩展开发的 TypeScript SDK、宿主契约与主题 CSS token。
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — 框架无关的 TypeScript 工具函数与可组合插件构建器。

## License

MIT
