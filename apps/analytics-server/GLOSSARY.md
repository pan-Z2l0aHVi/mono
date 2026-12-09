# Analytics Server

产品分析后端上下文，负责接收前端产生的原始埋点、用户行为与错误信号，并通过清洗、去重与汇总产出可供产品决策使用的分析指标。

## 采集与信封

**Event**:
前端在某一时刻上报的一条离散产品信号（包括页面访问、用户交互行为或运行期错误）。
_Avoid_: Log, Track item, Record, Message

**Event Envelope**:
每条 **Event** 必须遵循的统一外层结构，由事件名称、**Client Timestamp** 与 **Payload** 组成。
_Avoid_: Schema, Wrapper, Packet

**Payload**:
**Event Envelope** 中承载事件自有属性与可选来源标识（如所属应用）的开放结构数据体。
_Avoid_: Properties, Body, Data, Metadata, Extra

**Client Timestamp**:
**Event** 在客户端实际发生时的毫秒级时间点，是产品分析统计的主时间轴。
_Avoid_: Time, Created At, Server Time

**Received At**:
服务端接收到 **Event** 时的时间点，仅用于观测传输延迟与识别客户端时钟偏移，不替代 **Client Timestamp**。
_Avoid_: Event Time, Occurred At

**Ingest Batch**:
单次上报请求中携带的一条或多条 **Event** 集合；批次内允许部分接收合法事件并丢弃非法条目。
_Avoid_: Chunk, Request, List

## 原始、清洗与汇总

**Raw Event**:
通过采集校验后按原样保留的 **Event** 及其 **Received At** 元数据，作为不可变事实源供下游处理与重放。
_Avoid_: Staging record, Unprocessed log

**Canonical Hash**:
对 **Event** 的名称、**Client Timestamp** 与经 RFC 8785 (JCS) 规范化后的 **Payload** 计算出的带版本前缀的内容摘要（`v1:<sha256-hex>`），用于在无客户端唯一标识时识别重复投递。
_Avoid_: Event ID, Request ID, Signature

**Cleaned Event**:
**Raw Event** 经 **Canonical Hash** 去重、`payload.app` 规范化与时钟偏移打标后形成的可分析明细事件。
_Avoid_: Processed record, Normalized log

**Dead Letter**:
因确定性数据错误（如 `client_ts_ms` 越界或无法满足 RFC 8785 JCS 序列化约束）被隔离至 `raw_event_dead_letters` 的不可清洗 **Raw Event**，不阻塞主消费游标推进，可通过修复后执行 `replay` 重放清除。
_Avoid_: Poison pill, Failed log, Error event

**Clock Skewed**:
当 **Client Timestamp** 超出服务端 **Received At** 的非对称允许窗口（`CLOCK_SKEW_FUTURE_MAX` / `CLOCK_SKEW_PAST_MAX`）时赋予 **Cleaned Event** 的布尔标记；该事件仍保留在明细与 **Rollup** 中。
_Avoid_: Invalid timestamp, Dropped event

**Rollup**:
基于 **Cleaned Event** 按 UTC 小时（`1h`）或 UTC 日（`1d`）时间桶与 `(app, event)` 维度聚合而成的产品分析计数指标。
_Avoid_: Report, Dashboard, Stats, Summary
