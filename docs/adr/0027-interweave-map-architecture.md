# ADR-0027: Interweave 关系图谱页（Map）产品与前后端架构

- **Date**: 2026-11-30
- **Status**: 已接受
- **关联**: ADR-0008（Interweave 后端边界与 Wails Allowlist）、ADR-0009（SQLite 持久化与 WAL）、ADR-0024（原生顶部菜单与设置所有权）

## 背景

Interweave 的后端 `MapService` 已提供 `GetGlobalMap` 与 `GetLocalMap` 两套基础查询，但前端 `/map` 路由仍为占位空态页。落地关系图谱页需同时满足三项核心诉求：

1. **产品定位**：作为基于共享语义标签派生的双层渐进式主题探索器，帮助用户发现主题聚类、跨主题桥接（bridges）与未连通资源（无标签资源），且严格遵守不持久化画布布局或手工连线的产品边界。
2. **体验与性能**：画布操作流畅度不低于 ComfyUI（60–120fps、零主线程阻塞），视觉风格偏向消费级 C 端（色彩柔和丰富、曲线自然、动效顺滑），而非冷硬的 B 端流程图。
3. **后端解耦与扩展性**：将图谱计算统一收敛至 Go 后端以发挥多核并发优势，并保持领域层原子化、无 UI 耦合，为未来接入 MCP Server 预留无缝调用通道。

## 决策

### 1. 产品形态：纯标签画布 + 模态抽屉堆叠

- **画布构成**：画布仅渲染标签共现网络（纯标签节点 + 共享资源共现边），不将资源节点铺入画布，避免资源增多后退化为“毛球”。
- **触发与漫游节奏**：
  - **单击节点/连线**：原地高亮焦点及一跳邻域、其余节点/连线淡出（不重排全图），平滑微调居中并在焦点旁浮出「查看 N 项资源」胶囊。
  - **双击节点/连线或点击浮出胶囊**：打开模态 `web-ui-drawer` 展示对应资源（标签看单标签资源、连线看双标签交集桥接资源）。双击判定绑定首次 `pointerdown` 命中的目标 ID 与屏幕抖动阈值（`<= 4px`），不依赖 `flyTo` 平移后的二次命中检测，并对连续同目标 `focus` 去重。
  - **抽屉堆叠与原地编辑**：标签/连线/未标记三类列表均复用 `web-ui-drawer`、`ResourceRow` 与单行右键菜单（不做抽屉内批量多选）；标签抽屉顶部提供共现标签 chip，点击原地切换抽屉焦点、同步画布高亮并压入去重后的 `focus` 动作。点击资源左键叠开 `PreviewDrawer`，右键/详情叠开 `DetailDrawer` / `EditTagsDialog`，修改后由后端事件驱动图谱刷新。抽屉头部「在资料库中查看」入口仅在资料库路由支持对应筛选参数时展示（单标签默认展示）。
  - **统一失效兜底**：后端事件刷新后，若标签本体消失、连线交集归零或未标记清空，**只要上层仍有任意堆叠抽屉或 Dialog 打开**，底层列表抽屉保留壳体并切换为空态提示，不销毁上层抽屉；待抽屉栈全部关闭后再自动清理失效焦点并退回全局。
- **顶栏与画布 HUD**：
  - 顶栏（`slot="header"`）左侧为图谱专用「撤销 / 重做」按钮；右侧初版仅放展开式搜索框（复用资料库交互）。区分「搜索预览态」与「选中提交态」：输入时画布实时高亮匹配节点并展开下拉（下拉项在 `mousedown` 阻止默认失焦）；未选中直接清空/失焦时仅恢复搜索前高亮态（不触发 `flyTo`）；回车/点击选中后即提交新焦点并退出预览态，后续清空输入框不再回滚已提交焦点。若选中项为当前被隐藏的孤立标签，下拉标注“已隐藏”，选中时合并为单条复合动作自动取消隐藏并定位聚焦。
  - 画布左下角常驻「未标记资源」胶囊（仅 `UnconnectedCount > 0` 时显示，点击打开未标记抽屉）；右下角放紧凑视口工具条（适配全图、放大/缩小、「隐藏孤立标签」开关）。
- **空态与降级**：0 标签节点展示引导空态（有未标记资源时提供直接打开未标记抽屉按钮）；有标签 0 边时正常渲染并在底部轻提示；大规模标签采用离散缩放阶梯（LOD 阈值）控制权重显示门槛与像素截断，仅在相机静止或跨阶梯时重算可见标签，避免连续缩放期间文字闪烁。

### 2. Action Stack、快捷键与离页保护

- **只追加 Action Stack 与纯函数归约**：
  - 记录三类不可变动作：`focus`、`moveNode`（仅移动被拖拽单个节点本身，合并单次连续拖拽为 1 条固定世界坐标相对位移 `(dx, dy)`，并附带操作时所属连通分量的拓扑签名）、`toggleIsolated`（含复合动作：搜索定位隐藏孤立标签；隐藏孤立标签时同步清除当前孤立焦点）。高频滚轮缩放/平移不入栈，不回滚数据库写操作。
  - 节点相对位移完全由 `stack[0..cursor]` 对当前存活且**所属连通分量拓扑未变**的节点纯函数归约计算（分量拓扑已变的旧偏移自动失效跳过）；`isolatedVisible` 作为独立受控布尔态响应开关与回放揭露，不混入位移归约。`Undo`/`Redo` 惰性跳过目标已消失的条目。
  - `hasLayoutChanges` 纯派生：仅当存在任意存活且有效节点累计净位移 `|Σdx| > ε || |Σdy| > ε`（世界坐标单位）时为 `true`，排除 `focus`、`toggleIsolated` 与净位移归零的拖拽。
- **离页保护**：仅拦截应用内路由切离 `/map`（因画布布局不持久化，桌面端关闭窗口/退出应用不拦截）。当 `hasLayoutChanges` 为 `true` 时，路由守卫加防重入锁并在高于所有 `web-ui-drawer` 的顶层 Portal 弹出二次确认 Dialog，对弹窗卡片触发 `web-ui-shake`；按 `Esc` 或取消均决议守卫返回 `false` 并在 `finally` 释放锁；确认离开时统一关闭所有打开抽屉、清空会话栈并放行。
- **快捷键与 `Esc` 职责收窄**：
  - `/map` 页面级 `Esc` 监听不接管模态组件内部行为，仅以单一守卫 `if (hasAnyModalOpen) return;` 放行所有模态层（离页确认 Dialog、复用抽屉/弹窗各自保留标准 `Esc` 关闭），仅处理画布本地两级状态：搜索下拉收起/失焦 → 退出画布聚焦态。
  - 画布 `Cmd/Ctrl+Z` 与 `Cmd/Ctrl+Shift+Z` / `Ctrl+Y` 仅在 `/map`、非输入态、且无任何模态层打开时消费 Action Stack，其余场景放行原生文本编辑。**[待核实 Spike]**：实现前须在 macOS Wails 3 / WKWebView 上通过最小验证确认 AppKit 原生 `Edit` 菜单（`undo:`/`redo:`）在画布无输入焦点态是否截获 `Cmd+Z`；若被原生菜单吞掉，则通过既有 `menu` Service 在「`/map` 且无输入焦点且无模态层」布尔态翻转时同步路由开关，避免破坏全应用 Shadow DOM 表单的原生文本撤销。

### 3. 前端渲染架构：自研轻量 HTML5 2D Canvas 引擎

- **选型**：在 `frontend/src/components/map/engine/` 自研轻量 2D Canvas 纯 TypeScript 内核（零外部重图库依赖、不依赖 Vue，核心纯函数可独立单测），不引入 WebGL 图库（中文字体与圆角柔光定制成本高）或 SVG（千级元素缩放掉帧）。
- **模块拆分**：
  - `sprites.ts`：仅对柔和光晕层按 `TagColor` 调色板 + 深浅色主题预渲染离屏 Canvas Sprite，主循环以 `drawImage` 贴图彻底消除 `shadowBlur` 与每帧 `createRadialGradient`；节点本体圆与孤立虚线环保持矢量 `arc()` 绘制以保障高倍缩放清晰度；显式订阅主题切换与跨屏 DPR 变更重建光晕缓存与文字度量。
  - `renderer.ts`：Dirty Flag 按需重绘（静止 **0% CPU**）、Retina DPR 适配、AABB 视口剔除、点阵背景、分级二次贝塞尔弧线（常规非聚焦边及动画期间画单色半透明细弧线；聚焦态一跳邻域边在切入时执行一次 250–350ms 弹簧渐变与光晕淡入，收敛至静态高亮后停止 `rAF`，不做常驻无限呼吸动画）、矢量节点 + 光晕贴图、离散阶梯 LOD 文字。
  - `camera.ts`：视口矩阵、定点缩放、平滑 `flyTo` / `fitView`（`fitView` 始终基于当前可见节点集合实时计算包围盒）。刷新期相机策略：常规原地编辑保持相机不动，仅当当前聚焦节点或全图新 `bounds` 完全移出当前视口时才温和过渡居中/适配。
  - `hitTest.ts`：轻量 AABB 粗筛 + 线性扫描（节点优先，其次离散 4–8 段折线的二次贝塞尔边距离检测；千级节点 `< 0.2ms`，不引入四叉树/网格索引）。
  - `spring.ts`：临界阻尼弹簧插值器（驱动 hover、dim、刷新坐标平滑过渡与新增节点生长动画——有关联邻居从邻居质心生长，新增孤立标签在星环目标位原地淡入放大）。
- **双层混合 UI 与防抖**：Canvas 承载图谱本体；浮出胶囊由 `rAF` 直接写入 `style.transform`（零 Vue 帧滞后），移出安全区自动隐藏。前端对后端图谱变更事件做 `150–250ms` 防抖，并用递增请求序号 `reqSeq` 丢弃乱序响应。不在 Canvas 内构建虚拟焦点树，键盘探索主路径由顶栏搜索下拉与抽屉承担。

### 4. 后端架构：纯语义原子 API 与内存哈希布局引擎

严格按四层解耦，确保未来接入 MCP Server 时可直接复用 `core` 原子能力，零 2D 几何或 Wails 耦合：

1. **`backend/library/storage`（纯 SQL 原子查询）**：
   - `TagNodes` 关联 `tag_colors` 返回稳定 `Color`。
   - 新增 `ResourceIDsByTagPair(ctx, q, tagA, tagB, limit, offset)` 与 `UnconnectedResourceIDs(ctx, q, limit, offset)`，并为 `ResourceIDsByTag` 统一支持 `limit`/`offset` 与带主键决胜的确定性排序（如 `ORDER BY created_at DESC, id DESC`），同时返回 `Total`。
   - 新增覆盖索引 `CREATE INDEX IF NOT EXISTS idx_taggings_tag_resource ON taggings(tag_id, resource_id)`（与既有主键 `(resource_id, tag_id)` 互补），并移除冗余旧前缀索引 `idx_taggings_tag_id`。
2. **`backend/library/core`（纯语义原子 API，未来 MCP 直调此层）**：
   - `GetTagGraph(ctx) (*TagGraph, error)`：在**单个 SQLite 只读事务**（`BeginTx(ctx, &sql.TxOptions{ReadOnly: true})`）内顺序读取 `TagNodes`（含 `Color`）、`TagEdges`、`UnconnectedCount`、`TotalResourceCount`，借由 SQLite 快照隔离保证单次读取严格一致；不输出任何 2D 坐标或视觉字段。
   - `GetLocalMap(ctx, tagID, limit, offset)`、`GetBridgeResources(ctx, tagAID, tagBID, limit, offset)`、`ListUnconnectedResources(ctx, limit, offset)`：统一返回非 `nil` 列表切片（`make([]T, 0)`）与 `Total`/`HasMore`。抽屉刷新时以 `offset = 0, limit = max(pageSize, loadedCount)` 重拉已加载窗口，空态兜底严格依据 `Total === 0`（或标签本体不存在）。
3. **`backend/library/core/maplayout`（纯 Go 并发计算引擎，仅供桌面 UI 路径调用）**：
   - **拓扑哈希缓存（零 DB 迁移）**：不持久化 `tag_graph_revision` 表，直接对 `GetTagGraph` 返回的有序 `(tagIDs, edges[a,b,weight])` 计算 64 位内存拓扑哈希（如 FNV-1a / xxhash64，微秒级）作为缓存键；配合 `singleflight` 按哈希合并并发请求并响应调用方 `ctx.Done()`。修改标题、备注、标签颜色或增删未标记资源均不会触发无意义的 FR 重算。
   - **确定性分量间并发 + 确定性打包**：Union-Find 划分连通分量与孤立节点；各非孤立连通分量间用 Go 粗粒度并发执行单线程朴素 Fruchterman-Reingold（不引入 Barnes-Hut 四叉树与分量内分片；极端单分量 $N > 1000$ 时收紧迭代步数上限）；按分量内 `min(tag_id)` 固定排序执行确定性紧致打包；孤立标签排布在外圈柔和星环（0 边时按节点数与弧长设定最小基准半径）。
   - **固定物理尺度输出**：输出固定物理尺度的世界坐标 `x`/`y`、拓扑字段（`degree`/`component_id`/`component_hash`/`isolated`）与 `bounds`；纯前端视觉映射（`radius`、`norm_weight`）由前端渲染层计算。
4. **`backend/library/service`（Wails 薄外观，归属既有 `library` Allowlist）**：
   - `MapService.GetGlobalMap(ctx)` 串联 `core.GetTagGraph` 与 `maplayout.ComputeWithCache` 组装 `GlobalMapDTO`；新增 `GetBridgeResources`、`ListUnconnectedResources` 并为 `GetLocalMap` 补齐分页参数；所有返回顶层及嵌套 slice 保证非 `nil`。

## 取舍与后果

- **收益**：彻底消除前端布局计算阻塞与 SQLite 快照竞态；以内存拓扑哈希替代 DB 版本表，零 schema 迁移、零漏更风险；前端自研 2D Canvas 引擎代码量小（~800–1200 行）、静止 0% CPU 且完全掌控 C 端美学；`core` 原子层天然适配未来 MCP 接入。
- **代价**：自研 Canvas 引擎需自行维护命中检测、文字截断与 DPR/主题监听；放弃后端热启动后，分量内部拓扑变化时该分量的旧拖拽偏移会自动失效（但保留其他未变分量的拖拽偏移，由前端弹簧平滑过渡）。
- **实施前前置验证**：落地快捷键前先完成 1 项 macOS Wails 3 原生 `Edit` 菜单与 WKWebView `Cmd+Z` 的最小 Spike 验证。
