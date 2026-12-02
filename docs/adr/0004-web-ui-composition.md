# ADR-0004: Web UI 组合、渲染与受控 Layout 架构

- **Date**: 2026-07-30
- **Status**: 已接受

## 1. Overlay 交互策略

Overlay 组件族共享滚动锁定与焦点管理两类横切行为，按组件显式声明，不由全局默认隐式推导：

- `no-scroll-lock` 可选择退出背景滚动锁定；Dialog 使用原生 `<dialog>` / top layer，Popover 与 Tooltip 始终不锁定滚动。
- Tooltip 的 `trigger` 默认仅 `hover`（键盘与读屏用户从触发器自身读取信息，避免聚焦弹出面板干扰交互；仅当其确实承担可访问描述时由调用方显式设为 `hover focus`）。
- Select 打开时焦点保持在 combobox trigger 上，通过 `aria-activedescendant` 暴露当前选中项；Dropdown 与 Context Menu 使用循环方向键、Home/End、submenu 与 Enter/Space 导航；Popover 仅聚焦首个可用 `[autofocus]` 后代；Escape 由共享仲裁者统一裁决（见 §7）。

## 2. Overlay 定位引擎

**定位引擎唯一，定位路径按语义准入分级。**

- 全库唯一定位引擎为 `@floating-ui/dom`（版本由 workspace catalog 锁定）。
- 语义一致的 overlay 默认经 `defineOverlay` / `defineAnchoredPanel` 定位；`defineOverlay` 不为单一消费者扩展旋钮，能力扩展以出现第二个真实消费者为前提。
- 语义分歧的 overlay（如 `context-menu`）可拥有私有定位路径，准入条件：(a) 同一引擎与版本；(b) 分歧理由成文于组件内；(c) 引擎级通用知识在第二个组件出现时下沉到 shared。

## 3. 布局层叠

- `web-ui-layout` 管理同级区域层叠顺序：基础内容与侧边栏位于固定头部下方。
- 默认保留本地 Overlay；Portal Overlay 按「锚定 Portal → Toast → 加载 Overlay」顺序层叠；原生 Dialog 和 Drawer 始终位于浏览器 top layer。
- 显式 `overlayContainer` 的层叠上下文由调用方拥有，库不修改祖先样式。

## 4. 覆盖层内容迁移

覆盖层 panel 在文档流外（portal），消费者以声明式框架编写内容：

1. **打开态内容迁移**：tooltip、select、dropdown、context-menu 使用「打开迁入 portal、关闭迁回 + 身份追踪与注入补偿」。
2. **menu 族关闭态隐藏**：通过 slot 属性改写实现「未分配 → 不渲染」，节点留在原位。
3. **slot 属性边界约束**：组件对消费者节点的写入仅限上述两类，其余公开 DOM 属性一律不得写入。

## 5. Group 管理（`@lit/context` 下行通道）

受管子元素组合（segmented、radio-group、checkbox-group、button-group）使用 `ContextProvider` / `ContextConsumer`（`@lit/context`）：

- **载荷形状**：`ReadonlyMap<HTMLElement, Context>`——root 上单个 provider 整表广播，子项按自身元素取条目。
- **通信边界**：仅下行（disabled 继承、direction/isLast 展示态）；成员追踪、点击归因、选中态上行写回由 GroupController 直驱。
- **离开组语义**：子项移出子树时 `ContextConsumer` 静默退订，`defineGroupManaged` 在 `hostDisconnected` 显式清空上下文。

## 6. Design Token 体系

### 6.1 语义命名

- 文本前景：`--wui-color-text` / `text-secondary` / `text-tertiary` / `text-disabled`（不使用 `muted`、`faint`）。
- Focus：`--wui-color-focus-ring` / `--wui-focus-ring-width`。
- 对外 CSS custom property 使用 `--wui-*`；内部接线变量使用 `--wui-internal-*` 前缀。旧 token 命名不保留兼容别名。

### 6.3 语义 radius token

Radius 按控件、menu 和 overlay 用途命名，避免把用途绑定到数字大小。

### 6.4 排版与间距

排版按文字角色命名；间距采用共享数字尺度供组件局部 token 作为 fallback，边缘偏移与组件内部几何不属于该尺度。

## 7. 开启态 overlay 归属

共享 overlay 管理器维护逻辑父子关系并协调 Escape，确保嵌套 overlay 按内到外处理。组件只声明开启会话与不可关闭状态并在退场后释放；新增 overlay 必须 `claim` 才参与 Escape 仲裁。

## 8. Toast 与原生模态层

普通文档中的 `fixed` 元素不能越过原生模态 dialog 的 top layer；Floating UI virtual element 只提供定位参考，不能提升层级或解除 inert。对 web-ui 管理的原生模态层：

- 每个受管原生模态层提供透明、无动画的 toast 定位层（视觉动画作用于独立内容层，避免 transform 影响视口定位；drawer 拖拽与动画期间也不做逐帧坐标补偿）。
- 自动 toast 跟随最上层受管原生模态层，嵌套切换时迁移存续 toast；显式 `container` 保留原有挂载行为不参与自动迁移。
- 不包装全局原生 dialog 方法、不使用 Popover API、不创建模态 toast；第三方原生 dialog 不保证自动支持。变更须在 WebKit 与 Interweave 原生应用中实测命中、动画、拖拽与无障碍。

## 9. Layout 受控移动端状态

`web-ui-layout` 的 `mobile` 是默认 `false` 的受控布尔 property 并反射为同名 attribute。组件不测量视口也不派发 `mobile-change`，由应用负责断点判断、视口订阅与资源清理；CSS 通过 `web-ui-layout[mobile]` 选择布局子树（portal 到布局外的内容需独立样式策略）。

## 后果

- Overlay 定位引擎、Escape 仲裁、节点写入面、Group 上下行边界与 Layout 断点归属全部唯一明确。
