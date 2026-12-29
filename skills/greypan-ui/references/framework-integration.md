# 框架集成、构建插件与 Shadow DOM 适配

本文件记录在 Vite、Vue 3、React 19+ 中接入 `@greypan/web-ui`，以及处理 `<web-ui-theme>` ShadowRoot 和 `web-ui-layout` 受控 `mobile` 状态时的具体写法。

## 1. Vite 构建插件顺序

在 React 项目中使用 `unpluginWebComponents` 时，它必须排在 `react()` 之前：

```ts
plugins: [
  unpluginWebComponents({ /* ... */ }),
  react()
]
```

如果 `react()` 排在前面，JSX 会先被转换，导致自定义元素的按需导入注入失效。

## 2. Vue 3 绑定

- 在 Vite 的 Vue 插件里配置 `isCustomElement: tag => tag.startsWith('web-ui-') || tag.startsWith('WebUi')`。
- 动态布尔属性不要直接写 `:attr="cond"`。`@greypan/web-ui` 不做 `"false"` 字符串转布尔兜底，遵循原生 HTML 存在即 `true` 的规则。多词 kebab-case 属性（例如 `no-escape-close`），以及 Vue `shouldSetAsProp` 硬编码跳过的单词属性（`draggable`、`spellcheck`、`translate`、`autocorrect`），直接写 `:draggable="mobile"` 在 `false` 时会出问题。改用 `.propName`（如 `.noEscapeClose="busy"`、`.draggable="mobile"`）或 `:attr="cond || undefined"`（如 `:draggable="mobile || undefined"`）。
- 数组和对象属性（例如 `value`、`ariaLabels`）用 `.value="..."` 和 `.ariaLabels="..."` 传 property。
- 在 `window` 或 `document` 上判断键盘事件是否来自可编辑输入框时，遍历 `event.composedPath()`，不要只看被 Shadow DOM 重定向后的 `event.target`。

## 3. React 19+ 绑定

- 驼峰命名的 `aria*` 属性不要直接写在 JSX 上。React 19 开发模式会对 `<web-ui-layout ariaLabels={...} />` 这类写法报 `Invalid ARIA attribute` 警告。改用 `ref` 配 `useLayoutEffect` 直接赋给元素实例的 property：

```tsx
const layoutRef = useRef<WebUiLayout | null>(null)

useLayoutEffect(() => {
  if (layoutRef.current) {
    layoutRef.current.ariaLabels = layoutAriaLabels
  }
}, [layoutAriaLabels])
```

- `@greypan/web-ui` 导出的 `WebUiCSSProperties` 允许在 `style` 对象里直接写 `--wui-*` 变量：

```tsx
<web-ui-dialog
  open={open}
  controlled
  no-backdrop-close
  noEscapeClose={busy}
  style={{ '--wui-dialog-max-height': '70vh' }}
  onopen-change={e => {
    if (e.target === e.currentTarget && !e.detail.open && !busy) onCancel()
  }}
/>
```

- 标准 DOM 事件（`input`、`change`、`focus`、`blur`）用驼峰写法；带连字符的自定义事件（例如 `open-change`）直接写精确的 `on<event>`，例如 `onopen-change`。

## 4. `<web-ui-theme>` ShadowRoot 与第三方库

`<web-ui-theme>` 是 LitElement ShadowRoot。如果在它里面挂载运行时往 `adoptedStyleSheets` 注入样式的第三方库（例如 CodeMirror 6 `EditorView`），必须显式传入 `root: document` 或对应的文档根配置，否则编辑器样式不会生效。

## 5. `web-ui-layout` 的受控 `mobile` 与 `portal` 作用域

- `web-ui-layout` 的 `mobile` 默认是 `false`，它是纯受控属性：组件自己不测量视口宽度，也不派发 `mobile-change` 事件。断点监听和清理必须由宿主应用自己实现，再把布尔值传给 `<web-ui-layout :mobile="mobile">`。
- `global.css` 里的 `@custom-variant mobile` 只匹配 `web-ui-layout[mobile]` 和它的后代。通过 `portal` 挂到布局外的浮层，以及和 `web-ui-layout` 平级的 `Dialog`、`Drawer`、`ContextMenu`，都不在它的子树里，`mobile:` 变体匹配不到。这些浮层的移动端样式必须由宿主 JS 的 `mobile` 状态直接切换。

## 6. `@greypan/icons` 导入与 Vite 开发插件

- 优先按图标集子路径导入（如 `import { lucideSearch } from '@greypan/icons/lucide'`），避免大型项目从根入口 `@greypan/icons` 全量拉起类型检查与开发预打包开销。
- Vite 项目接入 `@greypan/icons/vite` 的 `iconsDevPlugin()` 与 `withoutIconOptimizeDeps(webUiOptimizeDeps)`（要求 `vite >= 6.0.0`，仅 `serve` 阶段生效，生产构建由 Rolldown/Rollup 原生 Tree Shaking）：

```ts
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...withoutIconOptimizeDeps(webUiOptimizeDeps)] },
  plugins: [iconsDevPlugin()]
})
```

- 在 pnpm 等严格依赖管理环境下，使用 `@greypan/icons/vite` 前需在消费项目 `dependencies` 或 `devDependencies` 中直接声明 `@greypan/icons >= 0.2.0`。
