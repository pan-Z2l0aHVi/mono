---
paths:
  - '**/*.css'
  - '**/*.vue'
  - '**/*.tsx'
  - '**/*.jsx'
---

# UI 与样式约束

- **Tailwind CSS v4 优先（`apps/*`）**：能用 Tailwind v4 工具类（含任意值/任意属性、`before:`/`after:`、`group-*`/`has-*`、`@theme` 动画令牌）表达的样式一律直接写工具类，不手写自定义 CSS class 或 Vue `<style scoped>`；跨多文件高频复用的类串可在对应 app 内抽为常量。仅保留两类 CSS：① 基础设施样式（`index.html` 首帧骨架屏、`global.css` 的 `@import`/`@source`/`@custom-variant`/`@theme`/语义变量令牌/`html`/`body`/`:not(:defined)`/`@layer base`/`[data-window-drag]`/第三方与 Markdown 选择器）；② 确实超出工具类可读性边界的复杂样式（如 `grid-template-areas` 命名网格、多层 `mask-image` 景深、CSS 变量驱动多方向 hover 位移、多环关键帧动效）。
- **`classes.css` 层叠顺序**：各 app 引入 `@greypan/web-ui/classes.css` 时统一写为 `@import '@greypan/web-ui/classes.css' layer(components);`，且必须位于 `@import 'tailwindcss';` 之后，保证层序 `theme < base < components < utilities`（既不被 Preflight 反噬，也能由工具类按需覆写 `.wui-*`）。
- **非分层 `:focus-visible` 与 `data-*` 职责边界**：当 `global.css` 存在非分层通用 `:focus-visible` 规则时，未纳入同层豁免列表的节点无法用 Tailwind `focus-visible:outline-*` 覆盖；需要自绘焦点语言时通过专用 `data-*` 属性加入同层豁免列表。测试定位统一使用 `data-*` / `data-testid`，与样式豁免属性解耦。
- **跨 app 源码复用与动画简写**：app 通过 Vite `root` 复用其他 app 源码或引用 workspace 共享类串时，确保入口 `global.css` 与 `@source` 覆盖全部源码目录。带不同 `animation-delay` 的 `@theme` 动画应分别声明独立 `--animate-*` 令牌，避免 `animation` 简写覆盖 `[animation-delay:...]`。
- **Tailwind 间距**：padding、margin、gap、space 使用 Tailwind spacing 纯数字刻度（如 `p-3`、`gap-1.5`、`-mr-2`），不写 `p-[12px]`；仅刻度外数值（如 `5px`、`7px`）用 `px` 任意值。
- **自适应断点**：组件与 demo 内部按自身可用宽度响应，用 container query（`@container/name` + `@sm/name:`）；页面骨架、侧栏与 app 级 mobile 变体仍用视口断点；ResizeObserver 只做测量，不驱动布局。
- **单位**：CSS 长度用 `px`；无单位属性（`line-height`、`z-index`、`flex`、`opacity`）写纯数字。
- **同心圆角**：同心嵌套表面遵循 `外圆角 = 内圆角 + 间距`（不同单位按视觉等效 px 换算）；独立控件按设计需要设置。
- **强调色前景配对**：所有强调色填充表面默认使用白色文字和图标（不随浅/深色切换反转）；仅当白色与最终合成表面对比度低于 `3:1` 时改用黑色前景，填充与前景成组维护并在浅/深/系统外观及交互态下验证（`3:1` 为视觉一致性刻意权衡，非 WCAG AA 4.5:1 达标声明）。例外：`--wui-color-on-danger` 在深色模式下为保障小字号 AA 可读性有意采用黑色前景。
