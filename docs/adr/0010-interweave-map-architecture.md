# ADR-0010: Interweave 关系图谱页（Map）自研 Canvas 与 Go 布局架构

- **Date**: 2026-11-30
- **Status**: 已取代（由 [ADR-0014](./0014-interweave-universe-architecture.md) 取代）
- **关联**: [ADR-0007](./0007-interweave-backend.md)（后端分层与 SQLite 事务边界）、[ADR-0008](./0008-interweave-menu-and-settings.md)（原生菜单与 `Cmd+Z` 路由边界）

## 背景

`/map` 是基于共享语义标签派生的双层渐进式主题探索器，需严格遵守**不持久化画布布局或手工连线**的产品边界，并兼顾千级节点的 60–120fps 流畅渲染与未来 MCP 对纯语义图谱能力的零耦合复用。

## 决策

### 1. 产品形态：纯标签画布 + 模态抽屉堆叠

- **纯标签网络**：画布仅渲染标签节点与共享资源共现边，不铺入资源节点，避免资源增多后退化为“毛球”。
- **交互与失效兜底**：单击原地高亮一跳邻域并浮出胶囊；双击或点击胶囊打开复用 `web-ui-drawer` 的资源列表（支持单标签、双标签桥接与未标记三类视图）并可逐层叠开预览/详情/编辑抽屉。后端事件刷新后，只要上层仍有堆叠抽屉或 Dialog 打开，底层列表抽屉保留壳体并切换为空态提示，不销毁上层抽屉。

### 2. Action Stack、拓扑归约与离页保护

- **只追加 Action Stack**：记录 `focus`、`moveNode`（单次连续拖拽合并为 1 条世界坐标相对位移 `(dx, dy)` 并附连通分量拓扑签名）与 `toggleIsolated`（高频缩放/平移不入栈，不回滚 DB 写入）。
- **纯函数归约**：仅对存活且所属连通分量拓扑未变的节点累加位移（分量拓扑变化时该分量旧偏移自动失效跳过），`hasLayoutChanges` 仅在存在非零净位移时触发应用内离页二次确认（关闭窗口不拦截）。
- **快捷键收窄**：页面级 `Esc` 与 `Cmd/Ctrl+Z` 在有任意模态层打开时全部放行，仅消费画布本地状态；macOS 上若原生 `Edit` 菜单在无输入焦点态截获 `Cmd+Z`，通过既有 `menu` Service 同步路由开关避免破坏表单原生文本撤销。

### 3. 前端渲染选型：自研轻量 HTML5 2D Canvas 引擎

- 在 `frontend/src/components/map/engine/` 自研纯 TypeScript 2D Canvas 内核（零外部重图库依赖、不依赖 Vue），放弃 WebGL 图库（中文字体与圆角柔光定制成本高）与 SVG（千级元素缩放掉帧）。
- **性能策略**：光晕层按调色板 + 主题预渲染离屏 Sprite 贴图取代每帧 `shadowBlur`；Dirty Flag 按需重绘（静止 0% CPU）；AABB 视口剔除与离散阶梯 LOD 文字；轻量化 AABB + 线性命中检测（千级节点 `< 0.2ms`，不引入四叉树）；临界阻尼弹簧驱动过渡与新增节点生长动画；浮出胶囊由 `rAF` 直写 `style.transform`。

### 4. 后端架构：纯语义原子 API 与内存哈希布局引擎

按四层解耦，确保 MCP 可直接复用纯语义 `core` 层（零 2D 几何或 Wails 耦合）：

1. **`storage`**：提供带 `limit`/`offset` 与确定性排序的标签/桥接/未标记原子 SQL 查询，以及覆盖索引 `idx_taggings_tag_resource(tag_id, resource_id)`。
2. **`core`**：`GetTagGraph(ctx)` 在**单个 SQLite 只读事务**内顺序读取节点、边与计数，借快照隔离保证单次视图严格一致，不输出 2D 坐标或视觉字段。
3. **`core/maplayout`**：仅服务桌面 UI。基于有序 `(tagIDs, edges)` 计算 64 位内存拓扑哈希作为缓存键（**零 DB 迁移**，修改标题/备注/颜色或增删未标记资源不触发重算），配合 `singleflight` 去重并发请求；Union-Find 划分连通分量后跨分量并发执行 Fruchterman-Reingold 与确定性紧致打包，孤立标签排布于外圈星环，输出固定物理尺度世界坐标。
4. **`service`**：Wails 薄外观串联 `core.GetTagGraph` 与 `maplayout.ComputeWithCache` 组装 DTO，保证顶层及嵌套 slice 非 `nil`。

## 后果

- 消除前端布局阻塞与 SQLite 跨查询快照竞态，且无需维护持久化图谱版本表。
- 分量内部拓扑变化时该分量旧拖拽偏移自动失效，其余未变分量保持不变。
