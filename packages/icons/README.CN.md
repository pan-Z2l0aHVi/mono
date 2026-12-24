# @greypan/icons

[English](./README.md) | 简体中文

从 `@iconify-json/*` 生成的可按需 Tree Shaking 的 `IconifyIcon` 图标数据模块，供 `@greypan/web-ui` 的 `<web-ui-icon>` 或其他兼容 Iconify 数据格式的渲染器使用。

## 安装

```bash
pnpm add @greypan/icons
```

## 使用方式

按需导入所需图标。每个图标均为独立 ESM 模块且声明 `"sideEffects": false`，打包器会自动剔除未使用的图标：

```ts
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/icons'
```

将导入的 `IconifyIcon` 数据对象直接传给 `<web-ui-icon>`：

```tsx
<web-ui-icon icon={lucideSearch}></web-ui-icon>
```

## 新增图标

1. 在 `icons.used.json` 中登记 `<set>:<name>`（若引入新图标集，同步将 `@iconify-json/<set>` 加入 `devDependencies`）。
2. 运行 `pnpm --filter @greypan/icons run generate-icons` 重新生成 `src/generated/` 与 `src/index.ts`。

## License

MIT
