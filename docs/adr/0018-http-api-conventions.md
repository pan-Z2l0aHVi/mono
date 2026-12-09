# ADR-0018: 前后端 HTTP API 路由、状态码与错误信封规范

- **状态**：已接受
- **日期**：2026-12-09
- **关联文档**：`docs/adr/0013-backend-services-architecture.md`、`docs/adr/0017-user-server-architecture.md`、`docs/research/api-design-http-status-vs-business-code.md`

## 背景

本仓库面向 Web、Interweave 桌面端等客户端提供外部 HTTP/JSON 服务，需要在全仓基础架构层面统一前后端 HTTP API 的路由风格、状态码语义、响应信封与客户端错误处理契约，使所有后端服务与前端请求封装层遵循同一协议基线（`apps/user-server` 为首个落地参考实现）。

基于对 IETF RFC 9457、Google API Design Guide、Microsoft REST API Guidelines、Stripe、GitHub 以及国内新一代开放平台（微信支付 API v3、钉钉新版 OpenAPI、飞书开放平台、阿里云 OpenAPI 等）的一手规范调研（详见 `docs/research/api-design-http-status-vs-business-code.md`），全仓确定采用以下双层 HTTP API 规范。

## 决策

### 1. 路由与 HTTP 方法：资源 CRUD 与动作 POST 混合范式

- 外部接口统一以 `/v1/` 作为主版本号前缀，健康探针置于 `/health/live` 与 `/health/ready`。
- **资源实体操作**遵循标准 RESTful 动词：
  - `GET`：查询单个资源或列表（安全且幂等，无副作用）。
  - `POST`：创建资源。
  - `PATCH`：局部更新资源属性（未传字段保持原值）。
  - `DELETE`：删除或吊销资源（幂等或明确返回 `404`）。
- **状态机跃迁与非 CRUD 动作**采用显式动作 `POST`（如 `/v1/auth/login`、`/v1/auth/refresh`、`/v1/auth/logout-all`、`/v1/auth/change-password`），直接表达动作语义而不生造伪资源名词。

### 2. 双层错误模型：语义化 HTTP 状态码与字符串业务错误码正交拆分

所有外部 HTTP 服务采用**协议层 HTTP 状态码**与**业务层错误码**正交分工（不采用「全 HTTP 200 OK + 响应体 `code`」模式）：

- **HTTP 状态码**负责基础设施、网关、监控与通用客户端拦截语义：
  - `2xx`（`200` / `201` / `204`）：请求成功。
  - `400 Bad Request`：JSON 解析失败、未知字段或参数校验失败。
  - `401 Unauthorized`：缺少凭证、凭证无效、令牌过期或令牌重放。
  - `403 Forbidden`：已认证但无权限或账号禁用。
  - `404 Not Found`：路由或目标资源不存在（涉及私有资源防枚举时同样返回 `404`）。
  - `409 Conflict`：唯一键冲突或资源状态冲突（如邮箱已被注册）。
  - `413 Payload Too Large`：请求体超过体积上限。
  - `429 Too Many Requests`：并发或频率限流，附带 `Retry-After` 响应头。
  - `500 Internal Server Error`：未预期内部故障或 panic 恢复（响应体脱敏）。
  - `503 Service Unavailable`：服务启动未就绪、依赖不可用或停机排空期。
- **业务错误码（`error.code`）**负责同一 HTTP 状态码下的细粒度业务分支（例如 `401` 下区分 `invalid_credentials`、`unauthenticated`、`invalid_refresh_token`、`token_reused`）：
  - 统一使用稳定、自解释的**小写蛇形字符串枚举**（`snake_case`）。
  - `error.code` 为对外稳定契约；客户端仅按 HTTP 状态码与 `error.code` 做分支判断，不解析 `error.message` 文本（`error.message` 仅供开发者排障或兜底提示）。

### 3. 成功与错误响应信封

- **成功响应**：直接返回业务数据对象或集合（不额外套 `{"code": 0, "msg": "ok", "data": ...}` 外壳）；无返回体操作返回 `204 No Content`。
- **错误响应**：全仓库统一使用单层错误信封，并预留可选 `details` 数组供表单字段级校验错误向后兼容扩展：

```json
{
  "error": {
    "code": "invalid_request",
    "message": "human-readable diagnostic message"
  }
}
```

### 4. 请求追踪、缓存与安全响应头

- **请求追踪**：所有 HTTP 响应透出 `X-Request-ID` 响应头（透传合法客户端值或由服务端生成），并在服务端结构化访问日志与错误日志中记录 `request_id` 与 `error_code`。
- **敏感接口防缓存**：涉及凭证或令牌签发的端点在成功与错误路径均设置 `Cache-Control: no-store` 与 `Pragma: no-cache`。
- **限流与退避**：返回 `429` 或可控 `503` 时附带 `Retry-After` 响应头，供客户端执行标准退避重试。

### 5. 前端与桌面端客户端消费约定

- 客户端通过统一的 HTTP client 封装层集中处理响应与错误，业务组件只消费封装后的领域结果与强类型错误：
  - 基于 HTTP 状态码处理通用控制流：`401` 按 `error.code` 区分触发 single-flight 令牌刷新或跳转登录、`429`/`503` 读取 `Retry-After` 退避重试、`5xx` 上报服务端故障。
  - 基于 `error.code` 映射多语言 UI 提示与业务状态分支，不依赖 `error.message` 文本内容。
  - 严格请求体契约：客户端仅发送接口定义字段，服务端启用 `DisallowUnknownFields` 与请求体体积上限保护。

## 影响与取舍

- **正向收益**：反向代理、CDN、APM 与 Prometheus/OpenTelemetry 指标无需解析 JSON 即可准确统计 `4xx`/`5xx` 分布与 SLI/SLO；前端拦截器与 OpenAPI 工具链原生复用标准 HTTP 语义。
- **取舍**：浏览器 DevTools 对 `4xx` 业务错误按标准网络状态标红，前后端以统一 client 封装层与 `error.code` 为准，保持协议状态码语义完整。
