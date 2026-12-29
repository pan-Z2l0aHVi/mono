# `@greypan/web-ui` 组件组合写法

本文件整理组件嵌套顺序、样式搭配和事件处理上的约定。基础属性、色值和尺寸以 `packages/web-ui/src/` 源码为准。示例中的 `lucide*` / `octicon*` 图标导入方式与 Vite 开发插件配置见 [`framework-integration.md`](./framework-integration.md)。

## 1. `input` / `textarea` 配插槽按钮

嵌套顺序：`web-ui-input` 或 `web-ui-textarea` 里面放 `web-ui-tooltip[slot="suffix" portal]`，再放 `web-ui-button[icon variant="secondary" size="28"]`。

- `slot="prefix"` 只放图标或只读短前缀。`slot="suffix"` 只放一个紧贴当前输入值的辅助按钮，例如粘贴或选择文件。开了 `clearable` 时，保持单按钮紧凑样式。
- 外层输入框已经自带背景或毛玻璃，里面的按钮用 `variant="secondary"`、`size="28"`（图标 `16px`），再配 `shrink-0` 和 `[--wui-button-width:40px]` 做成小胶囊。在默认 `36px` 高度下用负外边距贴近右内边：`textarea` 默认 `padding: 7.5px 12px`，配 `-my-[3.5px] -mr-2`；`input` 默认 `padding: 0 12px`，配 `-mr-2`，让按钮四周离外框都大约 4px。
- 输入框放在 flex 或 grid 容器里时，加 `min-w-0` 和 `[--wui-input-width:100%]`（或直接加 `full`），避免默认的 `200px` 撑破窄容器。
- 隐藏输入框焦点框时，如果把 `--wui-color-accent` 设为 `transparent`，必须同时显式设置 `[--wui-color-caret:...]`。因为组件内部光标读 `--wui-color-caret` 并默认回退到 `--wui-color-accent`，宿主上的 Tailwind `caret-*` 穿透不进 Shadow DOM，不补的话输入光标会一起消失。
- 后缀按钮点击时要阻止冒泡（`@click.stop` 或 `e.stopPropagation()`），防止触发外框的点击聚焦。
- 宿主监听 `keydown` 处理 Enter 提交时，只响应 `!event.isComposing && event.target === event.currentTarget`。因为 Shadow DOM 里的原生输入框会把事件目标重定向到宿主，而 light DOM 里的 `suffix` 按钮不会。这样既不会在中文输入法选词时误提交，也不会在按钮上按 Enter 时误提交。

```vue
<web-ui-textarea
  full
  autosize
  :rows="1"
  :max-height="105"
  :value="draft"
  placeholder="输入或粘贴链接…"
  aria-label="链接"
  @input="handleInput"
  @keydown="handleKeydown"
>
  <web-ui-tooltip slot="suffix" portal content="从剪贴板粘贴">
    <web-ui-button
      class="-my-[3.5px] -mr-2 shrink-0 [--wui-button-width:40px]"
      icon
      variant="secondary"
      size="28"
      aria-label="粘贴链接"
      @click.stop="pasteFromClipboard"
    >
      <web-ui-icon :icon="lucideClipboardPaste" :size="16" />
    </web-ui-button>
  </web-ui-tooltip>
</web-ui-textarea>
```

## 2. `button-group` 配图标按钮

嵌套顺序：`web-ui-button-group[aria-label]` 里面放 `web-ui-tooltip[portal]`，再放 `web-ui-button[icon]`。

- 把同一类操作的 2 到 3 个按钮放进同一组，例如后退和前进、缩小放大和复原、复制和展开。不同类别拆成独立的组，每组都要写清楚 `aria-label`。
- `button-group` 会自动接管内部按钮的高度和共享毛玻璃底条。组内按钮不要再写 `size`，外观用默认或 `variant="ghost"`，同组图标尺寸保持一致：常规工具栏用 `18px`，紧凑的画布或代码块工具栏用 `15px`。
- 组内有危险操作时，不要破坏共享底条。带文字的危险按钮可以直接用 `variant="danger"`，它会走组件内置的高对比度混色。纯图标危险按钮保持默认或 `ghost`，只把图标颜色改成 `[--wui-icon-color:var(--wui-color-danger)]`，并在 `tooltip` 里用 `<span slot="content" class="text-(--wui-color-danger)">删除</span>` 标红提示文案。
- 多组 `button-group` 拼成悬浮工具条盖在画布上时，外层定位容器设 `pointer-events-none`，每个 `web-ui-button-group` 设 `pointer-events-auto`，这样组与组之间的空隙不会挡住画布拖拽或点击。

```vue
<web-ui-button-group aria-label="批量操作">
  <web-ui-tooltip portal>
    <span slot="content" class="text-(--wui-color-danger)">删除</span>
    <web-ui-button icon aria-label="删除" :disabled="selectedCount === 0" @click="onDelete">
      <web-ui-icon class="[--wui-icon-color:var(--wui-color-danger)]" :icon="octiconTrash16" />
    </web-ui-button>
  </web-ui-tooltip>
  <web-ui-tooltip content="找回" portal>
    <web-ui-button icon aria-label="找回" :disabled="!canRestore" @click="onRestore">
      <web-ui-icon :icon="lucideUndo2" />
    </web-ui-button>
  </web-ui-tooltip>
</web-ui-button-group>
```

## 3. `tooltip` 配图标按钮

嵌套顺序：`web-ui-tooltip[portal content="..."]` 里面放 `web-ui-button[icon aria-label="..."]`。

- 所有纯图标按钮外面都要包 `web-ui-tooltip[portal]`，按钮本身同时写 `aria-label`。`tooltip` 打开时会自动写入 `aria-description`，因为 `aria-describedby` 跨 Shadow DOM 会失效，所以不用手动写 `aria-describedby`。
- 不同位置按钮的常用尺寸和样式：

| 位置 | 按钮样式和 `size` | 图标尺寸 | 常见例子 |
| --- | --- | --- | --- |
| 页面顶部工具栏 | 默认 `glass`（主按钮用 `primary`），`36px` | `18px` | 新建、筛选、搜索、画布控制 |
| 弹窗标题栏或次级工具区 | `glass` 或 `ghost`，`size="28"` | `15px` | 标题栏快捷操作、紧凑按钮 |
| 列表行或分组卡片行内 | `variant="ghost"`，`size="24"` | `14px` | 重命名、编辑标签、复制、删除 |
| 标题或字段旁的问号说明 | `variant="ghost"`，`size="22"`，次级文字色 | `14px` | 紧贴标题旁的 `?` 帮助图标 |

- 列表行或卡片行里的删除图标按钮保持无底无框，用 `icon variant="ghost" size="24"`，只改文字色 `[--wui-button-color:var(--wui-color-danger)]`。
- 标题旁的帮助图标要加 `trigger="hover,focus"`，保证键盘 Tab 也能打开，并用绝对定位贴在标题旁边，避免撑高或挤动标题行。
- 复制或切换类按钮点击后，同步更新 `tooltip` 的 `content`、图标样式（例如成功时用 `text-(--wui-color-success)`）以及 `aria-pressed` 或 `aria-expanded`。复制结果配一个 `sr-only` 的 `aria-live="polite"` 节点供读屏播报。
- 只有在收起状态下才需要提示的按钮（比如收起的侧边栏项），用 `:disabled="!collapsed"` 控制开关。滚动列表最上面几行的 `tooltip` 设 `placement="bottom"`，防止气泡顶出视口。

## 4. `badge` 配按钮、`tooltip` 或 `popover`

- 带提示的独立按钮按 `web-ui-badge` 包 `web-ui-tooltip[portal]` 再包 `web-ui-button[icon]` 写，徽标贴在按钮角落，气泡独立定位。
- 作为 `popover` 触发器时，按 `web-ui-popover` 包 `web-ui-badge[slot="trigger"]` 再包 `web-ui-button[icon]` 写。`popover` 会往里找到可交互按钮，自动同步 `aria-expanded` 并在关闭时还回焦点。它不写跨 Shadow 的 `aria-controls`，不用手动补。
- `dot` 和 `count` 的用法：
  - 折叠起来的筛选面板有生效条件时，用 `dot`，这样按钮尺寸不会跳动，只在折叠且有条件时显示：`:dot="!filterOpen && hasPanelFilter"`。
  - 用来展示当前强调色的常驻色点（例如界面偏好按钮），一直显示 `dot` 并设置 `[--wui-badge-bg:var(--wui-color-accent)]`。贴在 `36px` 圆形图标按钮右下角时用 `placement="bottom-right" :offset-x="-5" :offset-y="-5"`。
  - 汇总多个条件的入口（例如高级筛选）用 `:count="activeCount"` 和 `placement="top-right"`。
  - 徽标亮起时，在 `badge` 或 `button` 上补上可读的 `aria-label`，例如「已应用筛选」或「已应用 N 项高级筛选」。

## 5. `popover`、`select[icon]` 和 `dropdown`

- 可展开搜索框。收起时是一个 `tooltip[portal]` 包 `button[icon]`。展开后换成 `web-ui-popover[trigger="none" placement="bottom-end" :open="resultsOpen"]`，里面放 `web-ui-input[slot="trigger" clearable autocomplete="off"]` 和 `slot="prefix"` 搜索图标。注意 `web-ui-popover` 没有 `controlled` 属性，要靠 `trigger="none"` 加 `:open`、`show()`、`hide()` 从外部控制。
- 搜索结果的 `popover` 设 `[--wui-popover-padding:0px]`，把内边距交给里面的结果滚动容器 `p-(--search-padding)`，外框圆角设为 `[--wui-radius-menu:calc(var(--search-radius)_+_var(--search-padding))]`。里面放 `<web-ui-empty>` 时重置 `[--wui-empty-min-height:0px] [--wui-empty-padding:12px]`。移动端展开搜索框要隐藏同级辅助按钮时，可以用 `mobile:hidden`，前提是按 `tokens-and-elevation.md` 配好了 `@custom-variant mobile`，且工具栏在 `web-ui-layout` 里面。
- 放分组卡片的 `popover`。要把面板底色和圆角对齐到浮层级别：`[--wui-color-surface-menu:var(--wui-color-surface-overlay)]`、`[--wui-radius-menu:var(--wui-radius-overlay,28px)]`、`[--wui-popover-padding:10px]`。里面的分组卡片圆角用 `calc(var(--wui-radius-overlay, 28px) - 10px)`（默认 `18px`），卡片里的分段选择器用 `web-ui-segmented[variant="raised"]`。
- 什么时候用 `select[icon]`，什么时候用 `dropdown`：
  - 单选一项配置（语言、主题、视图密度、排序字段和方向）用 `web-ui-select[icon portal aria-label="..."]` 配 `web-ui-icon[slot="trigger" :size="18"]`，直接复用内置的选中勾和键盘导航。
  - 一组独立操作用 `web-ui-dropdown` 配 `web-ui-button[slot="trigger"]`。菜单项图标放 `slot="prefix"`（`14` 到 `15px`），快捷键放 `slot="suffix"` 并用弱化文字色，危险操作放最下面并用 `web-ui-dropdown-divider` 隔开。如果点完菜单项马上要打开另一个弹窗，调用 `dropdown.hide({ instant: true })` 立刻关掉菜单，避免关闭动画重叠。

## 6. 折叠区、分段选择器和行内编辑

- `web-ui-collapse` 里面有横向滚动内容（例如代码块或宽表格）时，给横向滚动容器加 `contain-inline-size`，避免折叠网格被内容宽度撑大。开启 `peek` 底部渐隐时，把 `[--wui-collapse-peek-edge-color]` 设成和外层卡片一致的背景色，例如 `--wui-color-surface-glass`。
- `web-ui-segmented` 需要图标加短文字时，在 `web-ui-segmented-trigger` 里用 `<span class="inline-flex items-center justify-center gap-1.5">` 包 `13` 到 `14px` 图标和文字。放在分组卡片里用 `variant="raised"`，放在毛玻璃工具栏里改 `[--wui-color-surface:var(--wui-color-surface-glass)]` 让底色一致。
- `web-ui-editable-text` 旁边有行内图标按钮时，进入编辑状态后把重命名按钮换成一个同样大小的占位元素（例如 `size-6`），防止同行其他按钮左右移动。提交或取消编辑后，把焦点还给原来的触发按钮。
