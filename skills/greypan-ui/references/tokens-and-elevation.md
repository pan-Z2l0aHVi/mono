# Token 速查、海拔层级与样式入口

> 权威源：`packages/web-ui/src/components/theme/style.css` 及各组件 `style.css`。本文件只摘要高频决策令牌与 Tailwind v4 接线模板；完整清单与最新默认值以源码为准。

## 1. Tailwind v4 最小 `global.css` 接线

```css
@import 'tailwindcss';
@import '@greypan/web-ui/classes.css' layer(components);

/* 绑定 web-ui-theme 派生出的 resolved-appearance，确保应用内手动切深色同步生效 */
@custom-variant dark (&:where(web-ui-theme[resolved-appearance='dark'], web-ui-theme[resolved-appearance='dark'] *));

/* 同时响应应用内 motion="reduced" 与系统 prefers-reduced-motion */
@custom-variant motion-reduce {
  &:where(web-ui-theme[motion='reduced'], web-ui-theme[motion='reduced'] *) {
    @slot;
  }

  @media (prefers-reduced-motion: reduce) {
    @slot;
  }
}

/* 可选：仅匹配 web-ui-layout[mobile] 及其后代；同级 Dialog/Drawer 请改用 JS mobile 状态绑定 */
@custom-variant mobile (&:where(web-ui-layout[mobile], web-ui-layout[mobile] *));

/* 可选：将字号语义对齐 web-ui 四档 px 令牌 */
@theme inline {
  --text-xs: var(--wui-font-size-caption, 12px);
  --text-readout: var(--wui-font-size-readout, 13px);
  --text-sm: var(--wui-font-size, 14px);
  --text-title: var(--wui-font-size-title, 18px);
}
```

## 2. Elevated Grouped 表面海拔对照

| 层级 | 令牌 | 浅色（`light`） | 深色（`dark`） | 典型角色 |
| --- | --- | --- | --- | --- |
| 0 | `--wui-color-page` | `#fff` | `#111113` | 页面底布 |
| 1 | `--wui-color-surface-sidebar` | `rgb(247 248 252 / 0.82)` | `rgb(26 26 29 / 0.84)` | 侧边容器表面 |
| 2 | `--wui-color-surface-overlay` | `rgb(248 248 252 / 0.92)` | `rgb(32 32 36 / 0.88)` | `Dialog` / `Drawer` 浮层底色 |
| 3 | `--wui-color-surface` | `#fff` | `#2c2c2e` | 浮层内分组卡片 / 快捷动作块 |
| 3+ | `--wui-color-surface-raised` | `#f2f2f7` | `#303034` | 抬升内层区域 / 预览列表容器 |
| 4 | `--wui-color-surface-menu` | `rgb(250 250 253 / 0.76)` | `rgb(48 48 52 / 0.82)` | `ContextMenu` / 下拉等锚定菜单 |

配套中性与分隔令牌：
- `--wui-color-surface-secondary` / `--wui-color-surface-control`：次级填充与控件槽底。
- `--wui-color-state-layer-hover` / `--wui-color-state-layer-active`：中性叠加交互态。
- `--wui-color-border`：发丝线分隔（浅 `rgb(0 0 0 / 0.1)`，深 `rgb(255 255 255 / 0.11)`）。
- `--wui-color-backdrop`：模态遮罩。

## 3. 文字、语义色与焦点环

- **文字**：`--wui-color-text`（主）、`--wui-color-text-secondary`（次）、`--wui-color-text-tertiary`（弱辅助）、`--wui-color-text-disabled`、`--wui-color-text-placeholder`。
- **语义色源**：`--wui-color-accent`、`--wui-color-success`、`--wui-color-warning`、`--wui-color-danger`、`--wui-color-danger-tint`（浅底危险文字档）、`--wui-color-info`。
- **前景配对**：`--wui-color-on-accent`（亮/暗均为 `#fff`）、`--wui-color-on-danger`（亮 `#fff`，深色为 `#000` 以保障小字号可读性）、`--wui-color-on-control`。
- **焦点环**：`--wui-focus-ring-width`（`3px`）、`--wui-color-focus-ring`（由 `--wui-color-accent` 混色派生）。

## 4. 排版、间距、圆角、阴影与层级

| 维度 | 令牌 | 默认值 / 含义 |
| --- | --- | --- |
| 字号 | `--wui-font-size-caption` / `-readout` / `--wui-font-size` / `-title` | `12px` / `13px` / `14px` / `18px` |
| 字重 | `--wui-font-weight-medium` / `--wui-font-weight-semibold` | `500` / `600` |
| 行高 | `--wui-line-height-tight` / `-snug` / `-normal` / `-relaxed` | `1.2` / `1.4` / `1.5` / `1.6` |
| 间距 | `--wui-space-1` ~ `--wui-space-6` | `4px` / `8px` / `12px` / `16px` / `20px` / `24px` |
| 圆角 | `--wui-radius-control` / `-menu` / `-overlay` | 胶囊 / `22px` / `28px` |
| 阴影 | `--wui-shadow-overlay` / `-panel` / `-glass` | 浮层 / 面板 / 玻璃外投影 |
| 布局层级 | `--wui-layer-inline-overlay` ~ `--wui-layer-sidebar` | `10` / `100` / `200` / `300` / `400` / `500` |
| 浮层层级 | `--wui-layer-menu` / `-nested` / `-toast` / `-loading` | `1000` / `1100` / `2000` / `3000` |

## 5. 动效与容器公开几何令牌

- **时长**：`--wui-duration-press`（`80ms`）、`-feedback`（`100ms`）、`-trigger`（`160ms`）、`-focus`（`200ms`）、`-float-enter`/`-exit`（`240ms`/`160ms`）、`-dialog-enter`/`-exit`（`320ms`/`260ms`）、`-drawer-enter`/`-exit`/`-nested`（`280ms`/`240ms`/`450ms`）、`-collapse-enter`/`-exit`（`200ms`/`160ms`）。
- **缓动**：`--wui-ease-enter`、`--wui-ease-dialog`、`--wui-ease-slide`、`--wui-ease-float`、`--wui-ease-swipe`。
- **`Dialog` 常用公开令牌**：`--wui-dialog-width`、`--wui-dialog-max-height`（**内容区**上限）、`--wui-dialog-inline-padding`、`--wui-dialog-padding-top` / `-bottom`、`--wui-dialog-close-top` / `-right` / `-size`、`--wui-dialog-title-gap`、`--wui-dialog-desc-focus-padding`、`--wui-dialog-desc-gap`、`--wui-dialog-footer-gap` / `-justify`、`--wui-dialog-bg`、`--wui-dialog-overlay-bg`。
- **`Drawer` 常用公开令牌**：`--wui-drawer-width`、`--wui-drawer-height`、`--wui-drawer-inset`（含 `-top` / `-bottom` / `-left`）、`--wui-drawer-radius`、`--wui-drawer-header-padding`、`--wui-drawer-content-padding`（含 `-top` / `-inline` / `-bottom`）、`--wui-drawer-footer-padding`、`--wui-drawer-close-top` / `-right` / `-size`、`--wui-drawer-bg`、`--wui-drawer-overlay-bg`。
- **公共工具类（`@greypan/web-ui/classes.css`）**：
  - `.wui-glass`：联动 `--wui-glass-corner-radius`、`--wui-glass-blur`、`--wui-glass-saturation`、`--wui-glass-brightness`、`--wui-glass-shadow`。
  - `.wui-glow`（方向修饰类 `-top` / `-bottom` / `-left` / `-right`）：宿主保持 `overflow: visible` 以免裁切羽化尾巴。
  - `.wui-no-select` / `.wui-selectable`：成对声明 `user-select` 与 `-webkit-touch-callout`。
