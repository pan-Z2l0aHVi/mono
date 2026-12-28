# CSS 变量、背景层级与样式接线

具体色值、像素和时长都在 `packages/web-ui/src/components/theme/style.css` 和各组件 `style.css` 里。本文件只写变量用途、背景层级顺序和样式接线方法，不抄写具体数值。

## 1. Tailwind v4 最小 `global.css` 配置

```css
@import 'tailwindcss';
@import '@greypan/web-ui/classes.css' layer(components);

/* 绑定 web-ui-theme 算出的 resolved-appearance，手动切亮暗主题时同步生效 */
@custom-variant dark (&:where(web-ui-theme[resolved-appearance='dark'], web-ui-theme[resolved-appearance='dark'] *));

/* 同时响应应用内 motion="reduced" 和系统 prefers-reduced-motion */
@custom-variant motion-reduce {
  &:where(web-ui-theme[motion='reduced'], web-ui-theme[motion='reduced'] *) {
    @slot;
  }

  @media (prefers-reduced-motion: reduce) {
    @slot;
  }
}

/* 可选：只匹配 web-ui-layout[mobile] 和它的后代；mobile 需宿主自行维护，portal/平级浮层作用域见 framework-integration.md */
@custom-variant mobile (&:where(web-ui-layout[mobile], web-ui-layout[mobile] *));

/* 可选：把 Tailwind 字号工具类映射到 web-ui 的四档字号变量 */
@theme inline {
  --text-xs: var(--wui-font-size-caption);
  --text-readout: var(--wui-font-size-readout);
  --text-sm: var(--wui-font-size);
  --text-title: var(--wui-font-size-title);
}

/* 默认推荐：让页面自写的原生控件焦点框对齐 web-ui，放进 @layer base 便于 Tailwind 工具类直接覆盖 */
@layer base {
  :where(
    a[href],
    button,
    input,
    select,
    textarea,
    summary,
    [tabindex]:not([tabindex='-1'], web-ui-switch),
    [contenteditable]:not([contenteditable='false'])
  ):focus-visible {
    outline: var(--wui-focus-ring-width, 3px) solid
      var(--wui-color-focus-ring, color-mix(in srgb, var(--wui-color-accent, #0088fe) 55%, transparent));
    outline-offset: 2px;
  }
}
```

## 2. 从底层到浮层的背景色顺序

浅色和深色主题用同一套从底到顶的层级顺序。深色主题靠提高亮度拉开层次，浅色主题靠实底卡片和半透明浮层拉开层次。

| 层级 | CSS 变量 | 用途 |
| --- | --- | --- |
| 0 | `--wui-color-page` | 页面最底层背景 |
| 1 | `--wui-color-surface-sidebar` | 侧边栏或辅助区域背景，半透明 |
| 2 | `--wui-color-surface-overlay` | `Dialog` 和 `Drawer` 的浮层卡片底色，毛玻璃半透明 |
| 3 | `--wui-color-surface` | 浮层里面的分组卡片和快捷按钮块背景 |
| 3+ | `--wui-color-surface-raised` | 卡片内部再抬高一层的区域或嵌套预览区 |
| 4 | `--wui-color-surface-menu` | `ContextMenu` 和下拉菜单等浮动菜单底色 |

配套的背景、交互和边框变量：

- `--wui-color-surface-secondary` 和 `--wui-color-surface-control` 用于次级底面和控件槽底。
- `--wui-color-state-layer-hover` 和 `--wui-color-state-layer-active` 用于中性悬停和按下态，不要各处自己写死 hover 或 active 颜色。
- `--wui-color-border` 用于 1px 细分割线，比如分组卡片行与行之间的左右内缩分割线。
- `--wui-color-backdrop` 用于模态弹窗背后的遮罩层。

## 3. 文字、状态色和焦点框变量

- 文字颜色从深到浅依次是 `--wui-color-text`（正文）、`--wui-color-text-secondary`（分区标题和说明）、`--wui-color-text-tertiary`（弱提示）、`--wui-color-text-disabled` 和 `--wui-color-text-placeholder`。
- 状态色包括 `--wui-color-accent`、`--wui-color-success`、`--wui-color-warning`、`--wui-color-danger`、`--wui-color-danger-tint`（较轻的危险文字色）和 `--wui-color-info`。
- 彩色背景上的文字和图标配 `--wui-color-on-accent`、`--wui-color-on-danger`、`--wui-color-on-control`。深色模式下 `--wui-color-on-danger` 是黑字，具体值以源码为准。
- 焦点框用 `--wui-focus-ring-width` 和 `--wui-color-focus-ring`。`web-ui` 的焦点环写在 Shadow DOM 里管不到原生元素，默认推荐按第 1 节在 `@layer base` 中对齐；如果项目有自定义焦点样式，按项目规范覆盖即可。

## 4. 其他常用公开变量

| 分类 | CSS 变量 | 用途 |
| --- | --- | --- |
| 字体与行高 | `--wui-font-size-caption`、`--wui-font-size-readout`、`--wui-font-size`、`--wui-font-size-title`；`--wui-font-weight-medium`、`--wui-font-weight-semibold`；`--wui-line-height-tight`、`--wui-line-height-snug`、`--wui-line-height-normal`、`--wui-line-height-relaxed` | 按文字角色选字号，不按像素号硬凑 |
| 间距 | `--wui-space-1` 到 `--wui-space-6` | 常用间距档位，局部微调不必强凑档位 |
| 圆角 | `--wui-radius-control`、`--wui-radius-menu`、`--wui-radius-overlay` | 从小到大分别用于按钮和输入框、浮动菜单、弹窗和抽屉 |
| 阴影 | `--wui-shadow-overlay`、`--wui-shadow-panel`、`--wui-shadow-glass` | 按浮层大小选对应的外投影 |
| 层级 | `--wui-layer-inline-overlay` 到 `--wui-layer-sidebar`；`--wui-layer-menu`、`--wui-layer-menu-nested`、`--wui-layer-toast`、`--wui-layer-loading` | 把页面层和浮动层分开，防止页面内容盖住菜单或弹窗 |
| 动效 | `--wui-duration-*`（`press`、`feedback`、`trigger`、`focus`、`float-*`、`dialog-*`、`drawer-*`、`collapse-*`）；`--wui-ease-*`（`enter`、`dialog`、`slide`、`float`、`swipe`） | 进场和出场时长分开，通常出场更快，且会自动响应 `motion="reduced"` |
| `Dialog` 尺寸与间距 | `--wui-dialog-width`、`--wui-dialog-max-height`（只限内容区）、`--wui-dialog-inline-padding`、`--wui-dialog-padding-top`、`--wui-dialog-padding-bottom`、`--wui-dialog-title-gap`、`--wui-dialog-desc-focus-padding`、`--wui-dialog-desc-gap`、`--wui-dialog-footer-gap`、`--wui-dialog-footer-justify`、`--wui-dialog-close-top`、`--wui-dialog-close-right`、`--wui-dialog-close-size`、`--wui-dialog-bg`、`--wui-dialog-overlay-bg` | 外部调整弹窗宽高、内边距和背景 |
| `Drawer` 尺寸与间距 | `--wui-drawer-width`、`--wui-drawer-height`、`--wui-drawer-inset`（以及 `-top`、`-bottom`、`-left`，没有 `-right`）、`--wui-drawer-radius`、`--wui-drawer-header-padding`、`--wui-drawer-content-padding`、`--wui-drawer-footer-padding`、`--wui-drawer-close-top`、`--wui-drawer-close-right`、`--wui-drawer-close-size`、`--wui-drawer-bg`、`--wui-drawer-overlay-bg` | 外部调整抽屉留边、圆角和内边距 |

## 5. 公共工具类

以下类来自 `@greypan/web-ui/classes.css`：

- `.wui-glass` 提供毛玻璃背景和描边。用 `--wui-glass-corner-radius` 让它和外层圆角对齐，也可以按需调 `--wui-glass-blur`、`--wui-glass-saturation`、`--wui-glass-brightness` 和 `--wui-glass-shadow`。
- `.wui-glow` 配合 `-top`、`-bottom`、`-left`、`-right` 在边缘加渐变羽化效果。加了这个类的元素必须保持 `overflow: visible`，否则边缘渐变会被裁掉。
- `.wui-no-select` 和 `.wui-selectable` 通过 `:where(...)` 以零优先级同时设置 `user-select` 和 `-webkit-touch-callout`，用来区分不能选中的界面按钮和可以复制的正文，业务样式可以直接覆盖。
