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
