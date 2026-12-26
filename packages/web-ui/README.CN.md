# @greypan/web-ui

<img src="https://cdn.greypan.com/markdown/bo-transparent.png" alt="web-ui-logo" width="160" />

[![npm version](https://img.shields.io/npm/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![node version](https://img.shields.io/node/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)

[English](./README.md) | 简体中文

## 在线体验

[![预览](https://cdn.greypan.com/components-family-zh.webp)](https://greypan.com/mono/react-web-ui-demo)

- [React demo](https://greypan.com/mono/react-web-ui-demo)
- [Vue demo](https://greypan.com/mono/vue-web-ui-demo)

## 快速安装

```npm
npm install @greypan/web-ui
```

```pnpm
pnpm add @greypan/web-ui
```

```bun
bun add @greypan/web-ui
```

```yarn
yarn add @greypan/web-ui
```

`lit`（Lit 3，见 `package.json` 的 `peerDependencies`）是必需的 peer dependency。如果项目尚未安装，请同时安装 `lit`。`@greypan/web-ui` 基于 Lit 3 与 ES2021 构建，运行环境需要支持 Custom Elements v1 与 Shadow DOM v1（`Chrome >= 111`、`Edge >= 111`、`Safari / iOS >= 16.4`、`Firefox >= 128`）。

推荐升级到最新版本的 React 或 Vue，因为新版框架对 Web Component 的原生支持更好。React 19 与 Vue 3.5 及以上版本可直接绑定 custom element 的属性与事件，并匹配本包内置的 TypeScript 类型定义；React 16.8 到 18 与 Vue 3.0 到 3.4 也可通过 wrapper、`ref` 绑定或 `.prop` 修饰符接入。

## 如何使用

组件是原生 custom element。使用标签前，先导入组件模块完成注册。可以在应用入口注册全部组件：

```ts
import '@greypan/web-ui'
```

也可以按需导入；每个用到的标签都需要对应的导入：

```ts
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/input'
```

按需加载时，命令式 API（如 `toast`、`imagePreview`、`shake`）也应从对应的 `@greypan/web-ui/components/*` 子路径导入；直接从根入口 `@greypan/web-ui` 做值导入会因组件注册副作用拉入全量组件（`import type` 纯类型导入不受影响）。在 Vite 8+（Rolldown）项目中，还可配合 `@greypan/web-ui/vite` 导出的 `webUiCodeSplittingGroups()` 收拢共享基础块。

### 框架版本支持说明

框架对 custom element 的支持程度取决于框架本身的版本能力，而不是本包限制了 React 19 或 Vue 3.5。

| 框架版本         | 属性传递与自定义事件                                  | 内置类型支持                    | 推荐接入方式                                             |
| ---------------- | ----------------------------------------------------- | ------------------------------- | -------------------------------------------------------- |
| React 19 及以上  | 原生支持 DOM property 赋值与 `on<event>`              | 支持（需 `@types/react >= 19`） | 直接在 JSX 中使用                                        |
| React 16.8 到 18 | JSX 仅传 attribute，不委托自定义事件                  | 使用本地 JSX 声明或 wrapper     | `useRef` + `useEffect`，React 17 到 18 可用 `@lit/react` |
| Vue 3.5 及以上   | 原生支持 `in` 属性判定、`.prop` 与 `@event`           | 支持（需 `vue >= 3.5`）         | 配置 `isCustomElement` 后在模板直接使用                  |
| Vue 3.0 到 3.4   | 原生支持 `in` 属性判定与 `@event`；3.2 起支持 `.prop` | 使用组件类或 `.vue` wrapper     | `isCustomElement`，3.2 到 3.4 可用 `.prop`               |

### React

#### React 19 及以上

React 19.0.0 起原生支持 custom element。客户端渲染时，若 JSX prop 对应元素实例上已有的 property，React 会直接作为 DOM property 赋值，其余作为 attribute 写入；自定义事件通过区分大小写、保留连字符的 `on<event>` 绑定。在 custom element 上书写标准 HTML 属性时需使用 `class` 和 `for`，而不是 `className` 和 `htmlFor`。

以下示例使用 React 19 和 TypeScript。

1. 在应用入口导入需要的组件，例如 `@greypan/web-ui/components/button` 和 `@greypan/web-ui/components/input`。
2. 在项目的 `src/vite-env.d.ts` 或 `env.d.ts` 中引入类型，并确保该文件包含在 TypeScript 配置的 `include` 中：

```ts
/// <reference types="@greypan/web-ui/types/react" />
```

3. 在 JSX 中使用组件：

```tsx
import { useState } from 'react'

export function App() {
  const [name, setName] = useState('')

  return (
    <>
      <web-ui-input value={name} placeholder="姓名" onInput={event => setName(event.currentTarget.value)} />
      <web-ui-button variant="primary" onClick={() => alert(name)}>
        问候
      </web-ui-button>
    </>
  )
}
```

使用 camelCase property 名称传递布尔值、数字、数组和对象，例如 `noScrollLock={true}`。布尔值应传入 `true` 或 `false`，不要写 `disabled="false"`：HTML 布尔 attribute 只要存在就表示启用。

原生事件使用 React 名称，如 `onClick`、`onInput`。自定义事件保留原事件名及连字符，例如：

```tsx
<web-ui-dialog open={open} onopen-change={event => setOpen(event.detail.open)} />
```

类型声明会为带连字符的自定义事件（如 `onopen-change`）生成 JSX prop；像 `closed` 这类不带连字符的自定义事件，请通过 `ref` 与 `addEventListener` 监听。命名 slot 写在子元素上，例如 `<div slot="header">`。需要元素实例时，可使用 `useRef<WebUiDialog>(null)`；`WebUiDialog` 等类型从 `@greypan/web-ui` 导入。

#### 较低版本：React 16.8 到 18

React 16.8 到 18 会将 JSX props 作为 HTML attribute 通过 `setAttribute` 传递，也不会在 JSX 中绑定 `open-change` 等自定义事件。非字符串属性与自定义事件需要通过 `useRef` 和 `useEffect` 绑定，React 17 到 18 也可以用 `@lit/react` 的 `createComponent` 自动封装：

```tsx
import '@greypan/web-ui/components/dialog'

import type { WebUiDialog } from '@greypan/web-ui'
import { type DetailedHTMLProps, type HTMLAttributes, type ReactNode, useEffect, useRef } from 'react'

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'web-ui-dialog': DetailedHTMLProps<HTMLAttributes<WebUiDialog>, WebUiDialog>
    }
  }
}

interface DialogProps {
  open: boolean
  noScrollLock?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
}

export function Dialog({ open, noScrollLock = false, onOpenChange, children }: DialogProps) {
  const ref = useRef<WebUiDialog | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.open = open
    el.noScrollLock = noScrollLock
  }, [open, noScrollLock])

  useEffect(() => {
    const el = ref.current
    if (!el || !onOpenChange) return
    const handler = (event: Event) => onOpenChange((event as CustomEvent<{ open: boolean }>).detail.open)
    el.addEventListener('open-change', handler)
    return () => el.removeEventListener('open-change', handler)
  }, [onOpenChange])

  return <web-ui-dialog ref={ref}>{children}</web-ui-dialog>
}
```

`@greypan/web-ui/types/react` 需要 `@types/react >= 19`。在 `@types/react` 18 及更早版本中，需如上在全局 `JSX.IntrinsicElements` 中按需声明封装的 custom element 标签。React 16.7 及更早版本缺少 Hooks，不推荐使用。

#### 可选：自动导入组件

使用 Vite 时，可安装 `@greypan/unplugin-web-components`，让插件根据标签自动导入组件；React 19 仍需保留 `/// <reference types="@greypan/web-ui/types/react" />` 类型引用（React 16.8 到 18 则保留上文的全局 `JSX.IntrinsicElements` 声明）。在 `vite.config.ts` 中将其放在 `react()` 之前（确保在 React 转换 JSX 标签前完成扫描），使用动态路由或按需加载时一并配置 `webUiOptimizeDeps`：

```npm
npm install -D @greypan/unplugin-web-components
```

```pnpm
pnpm add -D @greypan/unplugin-web-components
```

```bun
bun add -D @greypan/unplugin-web-components
```

```yarn
yarn add -D @greypan/unplugin-web-components
```

```ts
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...webUiOptimizeDeps] },
  plugins: [unpluginWebComponents({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', sideEffects: true }), react()]
})
```

### Vue

#### Vue 3.5 及以上

以下示例使用 Vue 3.5、Vite 和 TypeScript。

1. 在应用入口导入需要的组件，例如 `@greypan/web-ui/components/button` 和 `@greypan/web-ui/components/input`。
2. 在 `vite.config.ts` 中配置 Vue 编译器，将 `web-ui-*` 识别为 custom element：

```ts
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue({ template: { compilerOptions: { isCustomElement: tag => tag.startsWith('web-ui-') } } })]
})
```

3. 在项目的 `src/vite-env.d.ts` 或 `env.d.ts` 中引入类型，并确保该文件包含在 TypeScript 配置的 `include` 中：

```ts
/// <reference types="@greypan/web-ui/types/vue" />
```

4. 在模板中使用组件：

```vue
<script setup lang="ts">
import { ref } from 'vue'

const name = ref('')
function greet() {
  alert(name.value)
}
</script>

<template>
  <web-ui-input :value="name" placeholder="姓名" @input="name = $event.target.value" />
  <web-ui-button variant="primary" @click="greet">问候</web-ui-button>
</template>
```

动态绑定布尔值和非字符串值时使用 camelCase property 名称，例如 `:sidebarCollapsed="false"`；也可以使用 Vue 3.2 起提供的 `.prop` 修饰符或 `.` 简写（如 `.open="open"`）。自定义事件使用原事件名，例如 `@open-change="open = $event.detail.open"`。命名 slot 写在子元素的 `slot` attribute 上，不使用 Vue 的 `v-slot`。

Vue 3 的 `v-model` 仅原生支持表单标签（`<input>`、`<textarea>`、`<select>`）与 Vue 组件。对于 custom element，请显式绑定，例如表单组件用 `:value="name"` 与 `@input`，弹窗等状态用 `:open="open"` 与 `@open-change`。

#### 较低版本：Vue 3.0 到 3.4

配置 `isCustomElement` 后，Vue 3.0 到 3.4 的运行时行为与 Vue 3.5 一致：通过 `key in el` 自动赋值 DOM property，并用 `@event` 监听自定义事件；Vue 3.2 起还支持 `.prop` 与 `.` 简写（如 `:open.prop="open"`）。

由于 `@greypan/web-ui/types/vue` 依赖 Vue 3.5 为 `DefineComponent` 新增的 `TypeEl` 泛型参数，Vue 3.0 到 3.4 请勿引入该类型声明；需要标注模板 `ref` 类型时，从 `@greypan/web-ui` 导入 `WebUiDialog` 等组件类即可。

```vue
<script setup lang="ts">
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/dialog'

import type { WebUiDialog } from '@greypan/web-ui'
import { ref } from 'vue'

const open = ref(false)
const dialogRef = ref<WebUiDialog | null>(null)

function onOpenChange(event: Event) {
  open.value = (event as CustomEvent<{ open: boolean }>).detail.open
}
</script>

<template>
  <web-ui-button variant="primary" @click="open = true">打开弹窗</web-ui-button>
  <!-- Vue 3.0 到 3.1 请去掉 .prop，直接写 :open="open" 和 :noScrollLock="true" -->
  <web-ui-dialog ref="dialogRef" :open.prop="open" :noScrollLock.prop="true" @open-change="onOpenChange">
    <div slot="header">提示</div>
    <p>弹窗内容</p>
  </web-ui-dialog>
</template>
```

#### 可选：自动导入组件

安装 `@greypan/unplugin-web-components`，并将插件加入 Vite 配置。上面的 `isCustomElement` 配置仍然需要；Vue 3.5 及以上保留 `types/vue` 类型引用（Vue 3.0 到 3.4 请省略 `types/vue`），使用动态路由或按需加载时一并配置 `webUiOptimizeDeps`：

```npm
npm install -D @greypan/unplugin-web-components
```

```pnpm
pnpm add -D @greypan/unplugin-web-components
```

```bun
bun add -D @greypan/unplugin-web-components
```

```yarn
yarn add -D @greypan/unplugin-web-components
```

```ts
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...webUiOptimizeDeps] },
  plugins: [
    vue({ template: { compilerOptions: { isCustomElement: tag => tag.startsWith('web-ui-') } } }),
    unpluginWebComponents({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', sideEffects: true })
  ]
})
```

组件的属性、事件及完整示例见对应文档，例如 [Button](./docs/button.CN.md) 和 [Input](./docs/input.CN.md)。

## Classes

在应用入口引入一次 `@greypan/web-ui/classes.css`，即可在任意容器上使用共享样式工具类：

```ts
import '@greypan/web-ui/classes.css'
```

- **`.wui-glass`**：毛玻璃表面样式，自带背景模糊、饱和度增强与内高光描边；可通过 `--wui-glass-blur`（`8px`）、`--wui-glass-saturation`（`160%`）、`--wui-glass-brightness`（`1.06`）与 `--wui-glass-shadow` 调整。
- **`.wui-glow`**：纯 CSS 双段渐进羽化晕染背景层。单独使用 `.wui-glow` 为中心径向扩散，搭配 `.wui-glow-bottom`、`.wui-glow-top`、`.wui-glow-left` 或 `.wui-glow-right` 可沿对应边缘单向扩散。
- **`.wui-no-select` / `.wui-selectable`**：零特异性（`:where()`）选中控制类，成对声明 `user-select` 与 `-webkit-touch-callout`，便于在禁用控件区选中的同时允许子级正文恢复复制。

### Glow Token 表

| Token                           | 说明                                                                           | 默认值                                                          |
| ------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `--wui-glow-gradient`           | 完整 `background-image` 值；设为 `none` 仅保留双段模糊                         | 径向或方向色罩渐变                                              |
| `--wui-glow-direction`          | 方向修饰类下色罩与模糊遮罩共用的渐变方向                                       | 修饰类默认值（`to bottom` / `to top` / `to right` / `to left`） |
| `--wui-glow-gradient-direction` | 仅覆盖色罩 `linear-gradient` 的方向（优先级高于 `--wui-glow-direction`）       | `--wui-glow-direction`                                          |
| `--wui-glow-inset`              | 晕染层相对宿主盒子的 `inset`                                                   | 按 `--wui-glow-overhang` 向外探出                               |
| `--wui-glow-color`              | 色罩渐变起点色                                                                 | `--wui-color-page`                                              |
| `--wui-glow-blur`               | `backdrop-filter` 主模糊半径（外缘轻模糊按 `0.35×` 跟随）；设为 `0px` 关闭模糊 | `8px`                                                           |
| `--wui-glow-overhang`           | 晕染层向盒外探出的距离                                                         | `28px`                                                          |
| `--wui-glow-fade`               | 方向模式下模糊从全强度衰减至 0 的总长度（应不小于 `--wui-glow-overhang`）      | `56px`                                                          |
| `--wui-glow-opacity`            | 晕染层整体透明度                                                               | `1`                                                             |

## SSR（服务端渲染）

本包所有 JavaScript 入口（`@greypan/web-ui`、`@greypan/web-ui/components/*` 与 `@greypan/web-ui/vite`）均可在无 DOM 的纯 Node.js ESM 环境中安全导入，不会因访问浏览器全局变量而抛错。

- **服务端命令式 API 行为**：`toast(...)` 及其辅助方法（`toast.success`、`toast.info`、`toast.warning`、`toast.error`、`toast.close`、`toast.clear`）在无 `document` / `window` 时自动降级为安全 no-op。
- **Custom Element 注册与客户端水合**：组件元素注册仅在浏览器端模块求值时执行；SSR 阶段框架会正常输出 `<web-ui-*>` 宿主标签，待客户端脚本加载后由浏览器完成元素升级与水合。

## 其他导出入口

- **`@greypan/web-ui/vite`**：导出 Vite `optimizeDeps.include` 所需的 `webUiOptimizeDeps`，以及适用于 Vite 8+（Rolldown）`output.codeSplitting.groups` 的 `webUiCodeSplittingGroups()`。

需要配合 `<web-ui-icon>` 使用内置可按需 Tree Shaking 图标数据时，请安装独立包 `@greypan/icons`。

## Agent Skill

本仓库提供面向 AI 编程助手的 `greypan-ui` Agent Skill，用于在引用 `@greypan/web-ui` 或明确提及 `@greypan/web-ui` / `greypan-ui` 的项目中提供极简技术契约与浮层、分组容器的默认审美基线，同时保留主页面布局与创意自由。

### 安装与更新

```sh
npx skills add pan-Z2l0aHVi/mono --skill greypan-ui
```

安装后跟踪 `main` 分支，后续可通过以下命令更新：

```sh
npx skills update
```

`npx skills add` 从 GitHub 仓库源安装（不接受 npm 包名）。

### 核心能力

- **硬性技术契约**：仅消费公开 `--wui-*` 令牌（禁用 `--wui-internal-*`）、正确引入 `@greypan/web-ui/classes.css`（`layer(components)`）、将 Tailwind `dark:` / `motion-reduce:` 接入 `web-ui-theme`、以 `controlled` + `event.target === event.currentTarget` 驱动 `web-ui-dialog` / `web-ui-drawer`、处理 Vue `.prop` 绑定与 `portal` / `event.composedPath()` 及无障碍标注。
- **默认审美基线**：提供 `Elevated Grouped` 海拔分层、圆角毛玻璃浮层卡片、分组卡片与 `inset hairline` 分隔、中性 `state layer`、`focus-ring budget` 及窄屏 bottom-sheet `Drawer` 适配原则。
- **不限制的自由区**：不约束主页面宏观布局、信息架构、品牌调性或框架/状态管理选型。

### 源码与按需参考

- [SKILL.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/SKILL.md)：入口规则、硬性契约、默认审美基线、不限制的自由区与交付前验收清单。
- [tokens-and-elevation.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/references/tokens-and-elevation.md)：公开 `--wui-*` 令牌角色索引、`Elevated Grouped` 海拔极性与 Tailwind v4 `global.css` 接线模板。
- [overlay-recipes.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/references/overlay-recipes.md)：受控 `Dialog` / `Drawer` / 分组卡片 / 窄屏 Bottom Sheet / `ContextMenu` 范例与 Vue / React 绑定差异速查。

## License

MIT
