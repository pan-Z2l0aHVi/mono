# @greypan/app-scrollbars

> workspace 应用共用的覆盖式滚动条配置。

[English](./README.md) | 简体中文

## 提供什么

`@greypan/web-ui` 不依赖它。Web UI 组件使用原生 CSS 滚动条和 `--wui-scrollbar-handle` token。

`overlayscrollbars` 来自 workspace catalog，因此随包提供的 CSS 与各应用使用的运行时版本一致。

主指针为 coarse 的手机和平板上，默认配置会启用 `showNativeOverlaidScrollbars`。此时 OverlayScrollbars 保留平台原生覆盖式滚动条，不再绘制自定义滚动条。该行为只会在两轴原生滚动条都是覆盖式时生效；主指针仍为 fine 的触屏笔记本继续使用自定义滚动条。

## 用法

```ts
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react' // 或 overlayscrollbars-vue
```

导入本包时会同时加载样式表。把默认导出传给初始化 OverlayScrollbars 的位置。

```tsx
<OverlayScrollbarsComponent options={appScrollbarsOptions}>{children}</OverlayScrollbarsComponent>
```

要接管文档滚动条，请在**框架根节点挂载之前**（如 `createRoot(...).render(...)` 或 `createApp(...).mount(...)` 之前）初始化 `document.body`。本包还会注册 click-scroll 插件，点击轨道会滚动到点击位置。

```ts
import appScrollbarsOptions, { OverlayScrollbars } from '@greypan/app-scrollbars'

OverlayScrollbars(document.body, appScrollbarsOptions)
```

避免把 `document.body` 的初始化延后到根组件的 `useEffect` 或 `onMounted`。对 `document.body` 初始化 OverlayScrollbars 会把 `<body>` 下的现有子节点（如 `#root` 或 `#app`）移动到内部 viewport 容器中；如果已挂载子树内存在 `<iframe>`，节点移动会中断正在进行的加载（触发 `net::ERR_ABORTED`）并导致重新加载，同时让子树内的自定义元素额外经历一次 `disconnectedCallback` -> `connectedCallback`。在挂载前调用 `OverlayScrollbars(document.body, appScrollbarsOptions)` 可避开这一竞态，且 OverlayScrollbars 内部按目标元素缓存实例，HMR 下重复调用幂等。

## Token

| Token                           | 归属              | 含义                                                           |
| ------------------------------- | ----------------- | -------------------------------------------------------------- |
| `--wui-scrollbar-handle`        | `@greypan/web-ui` | 静止状态的 handle 颜色，由最外层主题镜像到 `documentElement`。 |
| `--app-scrollbar-handle-hover`  | 本包              | 悬停时的 handle 颜色。                                         |
| `--app-scrollbar-handle-active` | 本包              | 按下时的 handle 颜色。                                         |

原生滚动条没有悬停和按下状态，因此 `web-ui` 只定义静止 token。主题通过 `web-ui-theme[resolved-appearance]` 切换三档颜色。`<body>` 下的文档滚动条通过 `html:has()` 跟随。

## API

### 默认导出

OverlayScrollbars 的 `PartialOptions`。它应用随包的滚动条样式，滚动停止 2 秒后隐藏滚动条，让点击轨道时直接落到点击位置，不播放动画，并在粗指针设备上显示原生覆盖式滚动条。

### `APP_SCROLLBARS_THEME`

样式类名 `os-theme-macos`。它也是默认导出中的 `scrollbars.theme` 值，并定义在随包加载的样式表中。

### `shouldUseNativeScrollbars`

返回主指针是否匹配 `(pointer: coarse)`。没有 `matchMedia` 的环境返回 `false`。默认导出在模块求值时调用一次。

## SSR 说明

本包按约束保持单入口并在入口内 `import './style.css'`，以确保随包样式与配置对象始终成对加载。

- **带 CSS 处理能力的 SSR Bundler（Vite / Next.js / Nuxt）**：支持在 SSR 阶段导入，只需将 `@greypan/app-scrollbars` 加入对应的转译/打包白名单（例如 Vite 的 `ssr.noExternal` 或 Next.js 的 `transpilePackages`）。在无 `window` / `matchMedia` 环境下，`shouldUseNativeScrollbars()` 会安全回退返回 `false`。
- **纯 Node.js 原生 ESM 直接 `import`**：不支持（Node.js 原生无法解析 `.css` 模块导入），请确保仅在经过 bundler 处理的代码路径或客户端动态导入中使用。
