# ADR-0016: Analytics Server 采集契约与两段式数据管线架构

- **Date**: 2026-12-09
- **Status**: 已接受

## 背景

仓库需要一套面向前端页面埋点、用户行为与错误日志的后端采集与分析服务，实现原始事件接收、落盘、清洗整理与产品指标汇总。前端基础包 `@greypan/browser-kit` 已内置基于 `sendBeacon` / `fetch keepalive no-cors` 的批量上报能力（默认以 `text/plain` 传输 JSON、单片上限 64KB 且仅按字节分片、具有 at-least-once 重发特征），后端设计需与其传输约束对齐，同时沿用 [ADR-0013](./0013-backend-services-architecture.md) 的 Go 后端工程边界并先落地最小 Starter。

## 决策

### 仓库定位与传输层边界

- 服务落在 `apps/analytics-server/`（包名 `@greypan/analytics-server`），遵循 ADR-0013 的扁平 `apps/<name>-server/` 约定，作为公共产品分析服务，不引入 `go.work`。
- Starter 阶段仅启用 HTTP（Gin）监听，不引入 gRPC 服务端与 Protobuf 生成样板；埋点上报面向浏览器与 WebView 客户端，未来仅在出现真实高频内部服务调用需求时再按 ADR-0013 增量开启 `GRPC_ADDR`。

### 零预检采集契约、CORS 与统一事件信封

- 对外暴露统一采集入口 `POST /v1/ingest` 与预检入口 `OPTIONS /v1/ingest`。使用 `mime.ParseMediaType` 接受 `text/plain`、`application/json` 及缺失 `Content-Type` 的请求，兼容单条 JSON 对象与 JSON 数组批量体。CORS 中间件置于并发限流与业务路由之前覆盖所有响应，显式禁用 `Access-Control-Allow-Credentials`；白名单模式精确回显单源并始终输出 `Vary: Origin`。
- 事件信封仅强制三个顶层字段：`event`（非空字符串，先拒控制字符再裁剪首尾 ASCII 空格，UTF-8 字节长度 `1..128`）、`timestamp`（前端采集的严格毫秒级正整数，限定安全区间 `[946684800000, 4102444800000]` 作为入口防溢出护栏，作为分析主时间轴）与 `payload`（合法 UTF-8 JSON Object，嵌套深度 `<= 32`，流式拦截 `\u0000`/`0x00` 而不误杀字面量 `\\u0000`）。
- 服务端仅在元数据层补充 UTC 毫秒精度 `received_at`，用于观测上报延迟与识别客户端时钟偏移，不替代前端 `timestamp`。
- 多应用区分不设为顶层必填字段，亦不在采集接口校验写密钥或自定义认证 Header；来源产品通过 `payload.app` 约定携带，每 IP 限流与公网防滥用由外层网关承担，进程内仅保留挂载于 `POST /v1/ingest` 的全局在途并发保护（隔离 `/health/live` 与 `/health/ready`）。
- `@greypan/browser-kit` 的 `page-errors` 插件契约统一向 `{ event, timestamp, payload }` 对齐（将 `error` 与 `metadata` 收入 `payload`）；因该包为公开 npm 包，其 breaking change 安排独立版本变更。

### 两阶段部分接收与内容哈希去重

- 批量请求采用两阶段流式解析与部分接收策略（`202 Accepted`）：阶段一拒绝 UTF-8 BOM 与尾随字节，数组按流式计数截断超限（默认 `MAX_BATCH_SIZE=2000` 以匹配 `browser-kit` 64KB 字节分片）；阶段二逐条隔离校验并 `bytes.Clone` 脱离请求体缓冲，单条非法仅计入 `rejected` 与固定枚举 `rejected_reasons` 而不阻断同批合法事件，全部非法时跳过落盘返回 `400`。
- 信封不强制要求客户端生成或传递 `event_id`。针对前端本地队列恢复产生的 at-least-once 重复投递，Phase 2 清洗层采用合规的 RFC 8785 (JCS) 规范化实现计算带版本前缀的 `SHA-256("v1:" + event + "\x00" + client_ts_ms + "\x00" + jcs_payload)` 完成去重。

### 两段式异步数据管线与 Starter 边界

- 服务内部按两段式管线分层：
  1. **原始写入层（Raw Append-Only）**：HTTP 入口完成校验后，基于 `context.WithoutCancel(ctx)` 叠加独立写入超时调用 `RawEventStore.AppendBatch`（防止页面卸载断连中断落盘或误报 `503`），保留原始载荷供重放。
  2. **异步清洗与汇总层（Clean / Rollup Worker）**：后台消费原始事件，以基于 `client_ts_ms`（UTC）派生的 `event_day` 建立 `(event_day, canonical_hash)` 复合唯一约束幂等去重；分区路由严格按 `event_day` 落入热分区或专用默认/溢出分区（不动态创建任意年份分区），并独立记录 `clock_skewed` 标记与收敛 `payload.app` 基数后按小时/天聚合 Rollup。
- 最小 Starter 阶段参考 `apps/user-server` 落地 Go/Gin 工程骨架、`RawEventStore`（`AppendBatch`/`Ping`/`Close`）与有界内存环形缓冲实现、`IngestService` 与 `handler` 单点限频摘要日志、三段式优雅关停（ready 切 `503` + 摘流宽限期 → HTTP 排空 → 独立超时 `store.Close`），暂不引入数据库与后台 Worker 实现。

## 取舍

- **拒绝按信号类型分端点（`/events` + `/errors`）**：`browser-kit/tracker` 默认将行为埋点与页面错误混在同一批量队列发往单一 URL；统一信封 + `payload` 既匹配单队列传输，又允许不同 `event` 自由扩展字段而无需频繁变更顶层 Schema。
- **拒绝整批原子拒绝（400）与强制客户端 `event_id`**：`sendBeacon` / `no-cors` 无法消费响应体，整批拒绝会放大单条脏数据的丢数面；`tracker` 入队时已冻结含毫秒 `timestamp` 的数据快照，内容哈希足以覆盖重发去重并减少前端接入负担。
- **拒绝在 Starter 阶段内置单机 IP 限流、gRPC 与数据库选型锁定**：每 IP 限流归属外层网关；避免空服务背负未使用的 Proto 样板与过早耦合存储引擎（SQLite / PostgreSQL / ClickHouse 待真实数据量与查询形态明确后再定）。

## 后果

- 清洗层采用内容哈希去重时，必须遵循 RFC 8785 (JCS) 规范以保证跨实现确定性，且需接受「同一毫秒内产生的两条完全相同事件会被合并为一条」的语义边界。
- 由于采集端点不校验写密钥，生产暴露前必须在外层网关配置来源限制、请求体上限与每 IP 限流策略。
- 修改 `@greypan/browser-kit` 的 `PageErrorEvent` 输出结构属于公开 npm 包的破坏性变更，落地时需通过独立 Changeset 评估主版本影响。
- `apps/analytics-server` 的领域术语边界由 [`apps/analytics-server/GLOSSARY.md`](../../apps/analytics-server/GLOSSARY.md) 持续维护。
