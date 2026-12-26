# 令牌角色、海拔关系与样式入口

> 唯一权威源：`packages/web-ui/src/components/theme/style.css` 及各组件 `style.css`。本文件只记录**令牌角色、层级极性与接线方式**，不复抄具体色值、像素或时长字面量；取值一律以源码为准。

## 1. Tailwind v4 最小 `global.css` 接线

```css
@import 'tailwindcss';
@import '@greypan/web-ui/classes.css' layer(components);

/* 绑定 web-ui-theme 派生的 resolved-appearance，确保应用内手动切换亮/暗同步生效 */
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

/* 可选：仅匹配 web-ui-layout[mobile] 及其后代；同级 Dialog/Drawer 请由宿主 JS mobile 状态驱动 */
@custom-variant mobile (&:where(web-ui-layout[mobile], web-ui-layout[mobile] *));

/* 可选：将 Tailwind 字号工具类对齐 web-ui 四档角色令牌 */
@theme inline {
  --text-xs: var(--wui-font-size-caption);
  --text-readout: var(--wui-font-size-readout);
  --text-sm: var(--wui-font-size);
  --text-title: var(--wui-font-size-title);
}
```

## 2. Elevated Grouped 海拔极性

由低到高的容器层级关系（浅/深色保持同一逻辑顺序，深色靠明度抬升，浅色靠实底卡片与半透明浮层分层）：

| 层级序 | 令牌 | 角色定位 |
| --- | --- | --- |
| 0 | `--wui-color-page` | 页面底层画布 |
| 1 | `--wui-color-surface-sidebar` | 侧边导航或辅助容器表面（半透明分层） |
| 2 | `--wui-color-surface-overlay` | `Dialog` / `Drawer` 浮层卡片底色（毛玻璃半透明） |
| 3 | `--wui-color-surface` | 浮层内分组卡片与快捷动作块（与浮层底形成清晰分组） |
| 3+ | `--wui-color-surface-raised` | 抬升内层区域或嵌套预览容器 |
| 4 | `--wui-color-surface-menu` | `ContextMenu` / 下拉等锚定浮动菜单 |

配套中性与交互令牌：
- `--wui-color-surface-secondary` / `--wui-color-surface-control`：次级底面与控件槽底。
- `--wui-color-state-layer-hover` / `--wui-color-state-layer-active`：中性叠加交互态，用于避免各处自造 hover/active 色。
- `--wui-color-border`：发丝线分隔（如分组卡片行间的 `inset hairline`）。
- `--wui-color-backdrop`：模态遮罩层。

## 3. 文字、语义色与焦点环角色

- **文字阶梯**：`--wui-color-text`（主内容）→ `--wui-color-text-secondary`（分区标题/辅助说明）→ `--wui-color-text-tertiary`（弱提示）→ `--wui-color-text-disabled` / `--wui-color-text-placeholder`。
- **语义色源**：`--wui-color-accent`、`--wui-color-success`、`--wui-color-warning`、`--wui-color-danger`、`--wui-color-danger-tint`（轻量危险文字档）、`--wui-color-info`。
- **前景配对**：`--wui-color-on-accent`、`--wui-color-on-danger`、`--wui-color-on-control`（与对应填充成组消费；深色模式下 `--wui-color-on-danger` 的黑字例外以源码为准）。
- **焦点环**：`--wui-focus-ring-width`、`--wui-color-focus-ring`（统一组件 shadow 与页面自绘原生控件的键盘焦点语言）。

## 4. 其余公开令牌族索引

| 维度 | 令牌族 | 设计意图 |
| --- | --- | --- |
| 排版 | `--wui-font-size-caption` / `-readout` / `--wui-font-size` / `-title`；`--wui-font-weight-medium` / `-semibold`；`--wui-line-height-tight` / `-snug` / `-normal` / `-relaxed` | 按内容角色分级，而非无语义数字号 |
| 间距 | `--wui-space-1` ~ `--wui-space-6` | 统一节奏杠杆（局部光学微调不强求入阶） |
| 圆角 | `--wui-radius-control` / `-menu` / `-overlay` | 三档角色递增：控件胶囊、浮动菜单、大型浮层卡片 |
| 阴影 | `--wui-shadow-overlay` / `-panel` / `-glass` | 按承载层高度区分外投影强度 |
| 层级 | `--wui-layer-inline-overlay` ~ `--wui-layer-sidebar`；`--wui-layer-menu` / `-nested` / `-toast` / `-loading` | 布局层与浮动层分离，避免应用内容越级压住浮层 |
| 动效 | `--wui-duration-*`（`press`/`feedback`/`trigger`/`focus`/`float-*`/`dialog-*`/`drawer-*`/`collapse-*`）；`--wui-ease-*`（`enter`/`dialog`/`slide`/`float`/`swipe`） | 进出场节奏分离（通常出场快于入场），统一接入 `motion="reduced"` |
| `Dialog` 几何 | `--wui-dialog-width`、`--wui-dialog-max-height`（**内容区**上限）、`--wui-dialog-inline-padding`、`--wui-dialog-padding-top`/`-bottom`、`--wui-dialog-title-gap`、`--wui-dialog-desc-focus-padding`/`-gap`、`--wui-dialog-footer-gap`/`-justify`、`--wui-dialog-close-top`/`-right`/`-size`、`--wui-dialog-bg`/`-overlay-bg` | 浮层尺寸与留白外部覆写口 |
| `Drawer` 几何 | `--wui-drawer-width`、`--wui-drawer-height`、`--wui-drawer-inset`（及各向）、`--wui-drawer-radius`、`--wui-drawer-header-padding`/`-content-padding`/`-footer-padding`、`--wui-drawer-close-top`/`-right`/`-size`、`--wui-drawer-bg`/`-overlay-bg` | 浮动留边、窄屏贴边与内距外部覆写口 |

## 5. 公共工具类（`@greypan/web-ui/classes.css`）

- **`.wui-glass`**：毛玻璃底面与描边环，配合 `--wui-glass-corner-radius` 与宿主圆角同心，可按需调 `--wui-glass-blur` / `-saturation` / `-brightness` / `-shadow`。
- **`.wui-glow`**（方向修饰类 `-top` / `-bottom` / `-left` / `-right`）：渐进羽化边缘；宿主须保持 `overflow: visible` 以免裁切羽化尾巴。
- **`.wui-no-select` / `.wui-selectable`**：成对声明 `user-select` 与 `-webkit-touch-callout`，区分交互 chrome 与可复制正文。
