# Interweave 相册页（`/gallery`）虚拟滚动瀑布流与 `virtua` / `OverlayScrollbars` 集成调研

- **关联 Issue**：[#808](https://github.com/pan-Z2l0aHVi/mono/issues/808)（父级规划：[#806](https://github.com/pan-Z2l0aHVi/mono/issues/806)）
- **调研分支**：`research/gallery-masonry-virtua`（throwaway，不合并）
- **核心结论**：`apps/interweave/frontend` 当前已安装的 `virtua@0.54.2` 在 `virtua/vue` 中**原生导出了 `WindowMasonry` 与 `VMasonry`**。结合现有整页滚动（`document.body` + `OverlayScrollbars` + `scroll-timeline-guard.ts`）架构，**直接采用 `virtua/vue` 的 `WindowMasonry`** 是零新增依赖、最低适配成本且与 `ResourceList.vue`（`WindowVirtualizer`）同源的最优方案；同时需针对「DTO 暂无宽高比字段」「`lanes` 切换时视口外旧尺寸缓存未自动失效」及「视频悬停预览单实例解码器回收」三项约束做专门设计。

---

## 1. 仓库现有虚拟滚动与 `OverlayScrollbars` 架构盘点

### 1.1 依赖版本（一手来源：`pnpm-workspace.yaml`、`apps/interweave/frontend/package.json`、`virtua/package.json`）

| 依赖 | 工作区声明 | 实际解析版本 | 说明 |
| --- | --- | --- | --- |
| `virtua` | `catalog:` (`^0.54.2`) | `0.54.2` | `virtua/vue` 已导出 `VList`、`Virtualizer`、`WindowVirtualizer`、`VGrid`、`VMasonry`、`WindowMasonry`（见 `node_modules/virtua/lib/vue/index.d.ts`） |
| `overlayscrollbars` | `catalog:` (`^2.16.0`) | `2.16.x` | 通过 `@greypan/app-scrollbars` 统一配置 |
| `overlayscrollbars-vue` | `catalog:` (`^0.5.10`) | `0.5.x` | 提供 `useOverlayScrollbars` 与 `OverlayScrollbarsComponent` |

> 注：上游 `inokawa/virtua` 最新已发布 `0.56.0`（含 Fenwick tree 优化 `#1057` 与 scroll anchor 改进 `#1056`），而当前 `0.54.2` 已包含 `#1052` 引入的 `WindowMasonry`。

### 1.2 整页滚动与 `OverlayScrollbars` 集成模式

1. **应用入口守卫（`apps/interweave/frontend/src/main.ts` & `scroll-timeline-guard.ts`）**
   - `main.ts` 第 1 行强制导入 `./scroll-timeline-guard`，将 `window.ScrollTimeline = undefined`。
   - 原因：WKWebView 下内容高度在虚拟滚动中动态修正时，WebKit 不会重算 CSS 隐式 `ScrollTimeline` 区间，导致 OverlayScrollbars thumb 停在半途；置空后统一走 JS `--os-scroll-percent` 更新路径。
2. **文档级滚动初始化（`apps/interweave/frontend/src/App.vue`）**
   - `onMounted` 调用 `useOverlayScrollbars({ options: appScrollbarsOptions })` 直接挂载在 `document.body` 上。
   - `document.scrollingElement` 保持为 `html`（`documentElement`），窗口滚动语义完全原生。
3. **`@greypan/app-scrollbars` 策略（`packages/app-scrollbars/src/index.ts`）**
   - 配置 `autoHide: 'scroll'`、`autoHideDelay: 2000`、以及 `clickScroll: () => ({ clickScrollDistance: 0, clickScrollDuration: 0 })`（关闭 200ms 缓动，避免在虚拟列表点击轨道时卡顿）。
4. **页面壳与局部滚动区分（`AppLayout.vue`、`pages/library/index.vue`、`useOverlayScrollbarsViewport.ts`）**
   - **主页面（整页滚动）**：`AppLayout.vue` 独占 `web-ui-layout`，页面通过 `slot="header"` 挂载 sticky 顶栏，内容区不做 `overflow-y-auto` 容器，由 `WindowVirtualizer`（`ResourceList.vue`）直接读取 `document.scrollingElement` 并沿 `offsetParent` 链自动计算 `baseOffset`。
   - **弹窗/抽屉（容器滚动）**：`AddDialog.vue`、`ResourceLinkDialog.vue`、`RestoreDialog.vue`、`MapResourceDrawer.vue` 使用 `OverlayScrollbarsComponent` + `useOverlayScrollbarsViewport()` 将 `instance.elements().viewport` 传给 `<Virtualizer :scroll-ref="viewport">`。

### 1.3 现有媒体 DTO 与缩略图管线约束

- **媒体尺寸元数据缺失**（`apps/interweave/frontend/bindings/.../library/service/models.ts`）：
  `ResourceDTO` 仅含 `id`, `title`, `kind`, `size_bytes`, `manual`, `note`, `created_at`, `updated_at`, `sources`, `tags`；`SourceDTO` 仅含 `media_url`, `thumbnail_url`, `available`, `metadata` 等字段，**当前均无 `width`、`height`、`aspect_ratio` 或 `duration`**。
- **缩略图渲染铁律**（`apps/interweave/frontend/src/components/library/ResourceThumbnail.vue` & `PreviewDrawer.backfill.spec.ts`）：
  - 有 `thumbnailUrl`（`/resource-thumbnail/<id>`）时优先渲染 `<img>`，**列表与弹窗绝不创建离屏 `<video>`**；
  - 跨域/本地媒体 `<video>` 绝不强加 `crossorigin="anonymous"`，避免无 CORS 头时加载失败。

---

## 2. Vue 3 + 现有架构下多列瀑布流方案对比

| 评估维度 | 方案 A：`virtua/vue` 原生 `WindowMasonry`（推荐） | 方案 B：多个 `WindowVirtualizer` 分栏 / 行分组 | 方案 C：自研或引入 `@tanstack/vue-virtual` / `vlist` |
| --- | --- | --- | --- |
| **新增依赖** | 无（已内置于 `virtua@0.54.2`） | 无 | 引入第二套虚拟滚动栈或高自研维护成本 |
| **整页滚动与 `OverlayScrollbars` 兼容** | 原生复用 `createWindowDriver`，自动计算 `baseOffset`、兼容 `scroll-timeline-guard` 与 `clickScrollDuration: 0` | 多列同步 `baseOffset`、滚动锚定与 `scrollToIndex` 极难对齐 | `@tanstack/vue-virtual` 需手工维护 `scrollMargin` 与 `ResizeObserver` 批量锚定；`vue-virtual-scroller` 不原生支持 `document.scrollingElement` |
| **真瀑布流（最短列优先）** | 内置 `createMasonryLayout`（shortest-lane + 同高按索引平局规则） | 行分组会退化为等高网格；独立分栏在 resize 时跨列重分配会重建大量 DOM | 需自研或二次封装 |
| **键盘/焦点导航换算** | 提供 `getItemOffset(index)` 与 `getItemSize(index)`，可复用 `ResourceList.vue` 的 `listOffset + getItemOffset` 文档坐标算法 | 跨列上下左右方向键需额外构建空间索引 | 需自研 |
| **主要局限** | 1. 无 `keepMounted` prop（`VMasonry` 才有）<br>2. `lanes` 变更时视口外缓存尺寸不清空<br>3. 上游条目高度变化会导致下游换列 | 局限远大于方案 A | 集成与回归测试成本高 |

**结论**：选定 **方案 A（`WindowMasonry`）**，并在外层通过业务组件约束弥补其「未知宽高比抖动」与「列宽变化缓存脏读」问题。

---

## 3. 核心技术约束与源码级分析

### 3.1 已知 / 未知宽高比卡片高度估算（`virtua/src/core/layouts/masonry.ts` & `MasonryItem.tsx`）

1. **`virtua` 内部机制实证**：
   - 若未传 `itemSize`，`createMasonryLayout` 以 `40px` 作为初始 `defaultItemSize`，并在已测量总高度超过 `viewportSize * lanes` 时取已测量项高度的**中位数**重设 `defaultItemSize` 并触发全量重排（`computedIndex = -1`）。
   - `MasonryItem` 对尚未触发首帧 `ResizeObserver` 回调的条目（`sizes[index] === UNCACHED`）施加 `visibility: hidden`。若图片异步加载且容器未预留高度，首帧测出的仅为卡片文字/边框高度，图片加载完后高度骤增，会引发二次 `ACTION_ITEM_RESIZE` 与跨列跳变。
2. **应对策略**：
   - **首期（无后端宽高比字段）**：
     - 显式传入合理的 `itemSize`（例如 `260`）跳过 40px 初始猜测与中位数全量重排；
     - 为卡片媒体区设置受控占位与裁剪边界（如默认 `aspect-ratio: 4/3` 或 `min-height: 120px; max-height: 480px`），音频/无封面卡片采用固定紧凑比例（如 `1:1` 或固定高度），避免 `0px -> 400px` 剧烈跳变。
   - **演进方向（推荐补齐后端元数据）**：
     - 在缩略图生成或入库探测阶段提取并持久化 `thumb_width` / `thumb_height`（或 `aspect_ratio`）至 `SourceDTO`；
     - 前端即可在首帧渲染前通过内联 `aspect-ratio` 精确锁定媒体区高度，使 `ResizeObserver` 首帧即测得终态高度，彻底消除加载重排与跳列。

### 3.2 图片加载后防抖重排与滚动锚定（`virtua/src/core/driver.ts` & `store.ts`）

- **单帧批量合并**：`createWindowDriver` 使用单个 `ResizeObserver` 实例收集同一帧内所有变化的 `entries`，合并为一次 `store.$update(ACTION_ITEM_RESIZE, resizes)`，并以视口顶部基准项 `anchorIndex` 计算偏移差执行 `applyJump`（`_fixScrollJump`）补偿，防止视口上方卡片变高把当前阅读位置往下顶。
- **动态换列风险**：`createMasonryLayout` 按索引顺序「最短列优先」计算，上游任意索引 `i` 高度变化都会把 `computedIndex` 回退到 `min(index - 1, computedIndex)`，从而改变 `> i` 条目的 `laneIndexes`。
- **缓解约束**：
  - 已知宽高比时锁死媒体容器尺寸，图片 `onload` **不改变外框高度**（零重排、零换列）；
  - 未知宽高比时在 `<img>` 尚未完成前保持占位高，若采用自然宽高比撑开，必须限定 `max-height` 上限防止单张超长图打乱整屏多列分布；
  - 对 `<WindowMasonry>` 槽位根元素强制绑定稳定的 `:key="resource.id"`（同 `ResourceList.vue` 实践），确保重排/筛选时 DOM 节点与 `ResizeObserver` 观察身份一致。

### 3.3 窗口 Resize 与侧边栏折叠导致的列数（`lanes`）切换

- **源码实证**（`WindowMasonry.tsx` & `core/layouts/masonry.ts`）：
  - `WindowMasonry` 通过 `watchEffect(() => relayout(store, layout, props.lanes, props.gap))` 响应 `lanes` 与 `gap` 变更。
  - `layout.$relayout` 会重置 `computedIndex = -1` 并在无 `itemSize` 时重置估算集合，但**不会清空 `sizes` 数组**。
  - **关键约束**：当 `lanes` 从 4 切到 3（或侧边栏展开/收起、`DetailDrawer`/`PreviewDrawer` 开关导致容器宽度变化）时，每列宽度 $W_{\text{lane}} = (W_{\text{container}} - (lanes - 1) \cdot gap) / lanes$ 发生改变，按比例缩放的卡片高度也随之改变。视口**外部**已卸载卡片的 `sizes[index]` 仍残留旧列宽下的旧高度，会导致总高 `totalSize` 与滚动条比例暂时失真，直到对应卡片滚入视口被 `ResizeObserver` 重新测量。
- **应对策略**：
  1. **监听内容区宽度而非 `window.innerWidth`**：用 `ResizeObserver` 监听 `<main>` 瀑布流包裹层宽度计算 `lanes`（如 `Math.max(2, Math.floor((width + gap) / (MIN_COL_WIDTH + gap)))`），同时响应窗口缩放、侧边栏折叠（`AppLayout.vue` `60px` ↔ `sidebarWidth`）与右侧抽屉开关；
  2. **断点滞后与防抖**：对容器宽度变化施加 `100ms–150ms` 防抖或像素滞后阈值，避免连续拖拽窗口/侧边栏拖动手柄时每帧触发全量 `relayout`；
  3. **脏高度处理**：若未来后端提供 `aspect_ratio`，可在计算卡片高度时直接依据当前列宽派生精确像素高度（固定比例容器），或通过 `itemSize` + 轻量估算减少跨断点切换时的 `totalSize` 偏差。

### 3.4 视频悬停预览节点的挂载与内存回收约束

- **虚滚动窗口约束**：`WindowMasonry` 不支持 `keepMounted`（与 `WindowVirtualizer` 一致），卡片离开视口（超出 `bufferSize`，建议设 `256px`–`400px`）即被卸载；同时滚动期间 `WindowMasonry` 外层容器会自动挂 `pointer-events: none`，天然屏蔽滚动误触悬停。
- **悬停预览必须遵守的 5 条硬约束**：
  1. **全局单实例 + 悬停意图延迟**：设置 `180ms–250ms` `pointerenter` 防抖，且全局同一时刻**最多仅挂载 1 个**预览 `<video>`（新卡片激活或触发 `@scroll` 时立即销毁旧实例），防止快速扫过瀑布流时瞬间并发多个硬件解码器导致 WKWebView 内存飙升或解码失败。
  2. **显式管线卸载**：仅靠 `v-if` 移除 `<video>` 无法保证 WebKit 立即释放解码缓冲区；卸载前必须显式执行：
     ```ts
     videoEl.pause()
     videoEl.removeAttribute('src')
     videoEl.load()
     ```
  3. **属性与 CORS 规范**：仅在悬停激活后挂载 `<video muted playsinline loop autoplay preload="auto">`，并**禁止添加 `crossorigin="anonymous"`**（沿用 `PreviewDrawer.backfill.spec.ts` 既定约束）。
  4. **滚动/抽屉互斥**：监听 `WindowMasonry` 的 `@scroll` 事件及 `PreviewDrawer` 打开状态，一旦开始滚动或打开预览抽屉，立即终止悬停预览并回收节点。
  5. **可用性门禁**：仅对 `resource.kind === 'video'` 且 `mediaUrl` 非空（本地可用文件或直链视频）的资源启用悬停预览；`available === false` 或无 `mediaUrl` 的资源保持静态缩略图/占位图标。

---

## 4. 后续在 Map Issue #806 中建议收敛的动作

1. **首期组件选型**：明确 `/gallery` 瀑布流直接采用 `virtua/vue` 的 `WindowMasonry` + 应用级 `document.body` `OverlayScrollbars`（零新依赖）。
2. **宽高比策略决策**：确认首期是否接受无宽高比时的受控比例占位（`min/max-height` + `itemSize`），以及是否立项在 Go 后端缩略图管线中补充 `thumb_width` / `thumb_height`。
3. **扫选/交互细节**：若 `/gallery` 复用 `ResourceList.vue` 的拖拽扫选或悬停交互，需在 `WindowMasonry` 插槽根元素显式加 `pointer-events-auto` 覆盖滚动中的 `pointer-events: none`。
