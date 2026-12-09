# ADR-0016: Analytics Server 采集契约与两段式数据管线架构

- **Date**: 2026-12-09
- **Status**: 已接受

## 背景

仓库需要一套面向前端页面埋点、用户行为与错误日志的后端采集与分析服务，实现原始事件接收、落盘、清洗整理与产品指标汇总。前端基础包 `@greypan/browser-kit` 已内置基于 `sendBeacon` / `fetch keepalive no-cors` 的批量上报能力（默认以 `text/plain` 传输 JSON、单片上限 64KB 且仅按字节分片、具有 at-least-once 重发特征），后端设计需与其传输约束对齐，同时沿用 [ADR-0013](./0013-backend-services-architecture.md) 的 Go 后端工程边界并分阶段落地采集与两段式数据管线。

## 决策

### 仓库定位与传输层边界

- 服务落在 `apps/analytics-server/`（包名 `@greypan/analytics-server`），遵循 ADR-0013 的扁平 `apps/<name>-server/` 约定，作为公共产品分析服务，不引入 `go.work`。
- 阶段一与阶段二均仅启用 HTTP（Gin）监听，不引入 gRPC 服务端与 Protobuf 生成样板；埋点上报面向浏览器与 WebView 客户端，未来仅在出现真实高频内部服务调用需求时再按 ADR-0013 增量开启 `GRPC_ADDR`。

### 零预检采集契约、CORS 与统一事件信封

- 对外暴露统一采集入口 `POST /v1/ingest` 与预检入口 `OPTIONS /v1/ingest`。使用 `mime.ParseMediaType` 接受 `text/plain`、`application/json` 及缺失 `Content-Type` 的请求，兼容单条 JSON 对象与 JSON 数组批量体。CORS 中间件置于并发限流与业务路由之前覆盖所有响应，显式禁用 `Access-Control-Allow-Credentials`；白名单模式精确回显单源并始终输出 `Vary: Origin`。
- 事件信封仅强制三个顶层字段：`event`（非空字符串，先拒控制字符再裁剪首尾 ASCII 空格，UTF-8 字节长度 `1..128`）、`timestamp`（前端采集的严格毫秒级正整数，限定安全区间 `[946684800000, 4102444800000]` 作为入口防溢出护栏，作为分析主时间轴）与 `payload`（合法 UTF-8 JSON Object，嵌套深度 `<= 32`，流式拦截 `\u0000`/`0x00` 而不误杀字面量 `\\u0000`）。
- 服务端仅在元数据层补充 UTC 毫秒精度 `received_at`，用于观测上报延迟与识别客户端时钟偏移，不替代前端 `timestamp`。
- 多应用区分不设为顶层必填字段，亦不在采集接口校验写密钥或自定义认证 Header；来源产品通过 `payload.app` 约定携带，每 IP 限流与公网防滥用由外层网关承担，进程内仅保留挂载于 `POST /v1/ingest` 的全局在途并发保护（隔离 `/health/live` 与 `/health/ready`）。
- `@greypan/browser-kit` 的 `page-errors` 插件契约统一向 `{ event, timestamp, payload }` 对齐（将 `error` 与 `metadata` 收入 `payload`）；因该包为公开 npm 包，其 breaking change 安排独立版本变更。

### 两阶段部分接收与内容哈希去重

- 批量请求采用两阶段流式解析与部分接收策略（`202 Accepted`）：阶段一拒绝 UTF-8 BOM 与尾随字节，数组按流式计数截断超限（默认 `MAX_BATCH_SIZE=2000` 以匹配 `browser-kit` 64KB 字节分片）；阶段二逐条隔离校验并 `bytes.Clone` 脱离请求体缓冲，单条非法仅计入 `rejected` 与固定枚举 `rejected_reasons` 而不阻断同批合法事件，全部非法时跳过落盘返回 `400`。
- 信封不强制要求客户端生成或传递 `event_id`。针对前端本地队列恢复产生的 at-least-once 重复投递，清洗层采用合规的 RFC 8785 (JCS) 规范化实现计算带版本前缀的 `SHA-256("v1:" + event + "\x00" + client_ts_ms + "\x00" + jcs_payload)` 完成去重。

### 两段式异步数据管线与单二进制多模式运行

- 服务内部按两段式管线分层，通过 `STORAGE_DRIVER=memory|postgres` 保留无数据库本地调试能力，并在 `postgres` 模式下支持 `RUN_MODE=all|ingest|worker`：
  1. **原始写入层（Raw Append-Only）**：HTTP 入口完成校验后，基于 `context.WithoutCancel(ctx)` 叠加独立写入超时调用 `RawEventStore.AppendBatch`（防止页面卸载断连中断落盘或误报 `503`）。PostgreSQL 实现 `PgRawStore` 将原始载荷无损存为 `BYTEA`（避免 `JSONB` 对数值精度与键序的改写破坏 JCS 确定性），表 `raw_events` 按月对 `received_at` 做 `RANGE` 分区（热月 + `DEFAULT` 分区），并附带事务号 `txid (xid8)` 与 `id` 供 MVCC 零空洞消费。
  2. **异步清洗与汇总层（Clean / Rollup Worker）**：Worker 在单一持久连接上以 PostgreSQL Advisory Lock（`0x616e616c79740003`）实现单主热备选主，在同连接上严格按 `(txid, id)` 复合游标（配合 `txid < pg_snapshot_xmin(pg_current_snapshot())` 与 `last_received_at - 24h` 分区裁剪窗口）批量拉取 `raw_events`。清洗后经 `INSERT INTO cleaned_events ... ON CONFLICT (event_day, canonical_hash) DO NOTHING RETURNING` 幂等去重，并在**同一事务**内对 `RETURNING` 新增行按主键升序聚合并增量 Upsert `rollups_hourly`（UTC 整点）与 `rollups_daily`（UTC 自然日）；确定性清洗失败入 `raw_event_dead_letters` 不阻塞游标，瞬时错误退避重试。
  3. **分区维护与运维 CLI**：SQL 迁移经 `embed.FS` 内嵌二进制并由 `migrate` 子命令（默认 `MIGRATE_ON_START=false`）在迁移锁保护下执行；`EnsurePartitions` 在启动及 Worker Leader 每小时周期预建热月分区并支持 `DEFAULT` 分区无损搬迁（严格遵守 Worker 主锁先于分区锁的全局锁序与 `2s` `lock_timeout`）。另提供 `replay`（重放 `raw_events` ID 区间并同步维护增量 Rollup 与死信清理，不回改消费游标）与 `rebuild-rollups`（按单日短事务从 `cleaned_events` 重算 `[from, to)` Rollup），两者均以非阻塞 Worker 主锁互斥运行。
  4. **查询 API**：当 `STORAGE_DRIVER=postgres`、`QUERY_API_TOKEN` 非空且 `RUN_MODE != worker` 时，挂载受 `crypto/subtle.ConstantTimeCompare` Bearer Token 保护的 `GET /v1/rollups`（`1h`/`1d`）与 `GET /v1/events`（基于 `event_day` 分区裁剪与 Base64URL Keyset Cursor 分页）；否则返回 `404`。

## 取舍

- **拒绝按信号类型分端点（`/events` + `/errors`）**：`browser-kit/tracker` 默认将行为埋点与页面错误混在同一批量队列发往单一 URL；统一信封 + `payload` 既匹配单队列传输，又允许不同 `event` 自由扩展字段而无需频繁变更顶层 Schema。
- **拒绝整批原子拒绝（400）与强制客户端 `event_id`**：`sendBeacon` / `no-cors` 无法消费响应体，整批拒绝会放大单条脏数据的丢数面；`tracker` 入队时已冻结含毫秒 `timestamp` 的数据快照，内容哈希足以覆盖重发去重并减少前端接入负担。
- **Phase 2 选用 PostgreSQL 16 原生月分区 + 单连接 Advisory Lock Worker**：复用仓库已有后端生态与单二进制运维模型，以 `BYTEA` 原始日志、`xid8` 游标与同事务增量 Rollup 满足中小规模产品分析需求，避免过早引入独立消息队列或 ClickHouse 运维复杂度。

## 后果

- 清洗层采用内容哈希去重时，必须遵循 RFC 8785 (JCS) 规范以保证跨实现确定性，且需接受「同一毫秒内产生的两条完全相同事件会被合并为一条」的语义边界。
- 由于采集端点不校验写密钥，生产暴露前必须在外层网关配置来源限制、请求体上限与每 IP 限流策略；查询端点则强制依赖 `QUERY_API_TOKEN` 与 TLS 传输。
- 修改 `@greypan/browser-kit` 的 `PageErrorEvent` 输出结构属于公开 npm 包的破坏性变更，落地时需通过独立 Changeset 评估主版本影响。
- `apps/analytics-server` 的领域术语边界由 [`apps/analytics-server/GLOSSARY.md`](../../apps/analytics-server/GLOSSARY.md) 持续维护。
