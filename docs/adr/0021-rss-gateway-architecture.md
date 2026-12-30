# ADR-0021: 共享 RSS 归档网关（`apps/rss-gateway-server`）架构与安全边界

- **Date**: 2026-12-28
- **Status**: 已接受
- **关联文档**: [ADR-0013](./0013-backend-services-architecture.md)、[ADR-0018](./0018-http-api-conventions.md)、[ADR-0019](./0019-backend-services-deployment.md)

## 背景

既有 `/srv/rsshub` 栈直接运行 RSSHub 与 Miniflux（当前基线 2.3.7），若将两者直接暴露给客户端存在三类根因缺陷：Miniflux 日志脱敏不覆盖 `key` 参数易泄露访问密钥、刷新任务整行写回存在覆盖并发 `PUT` 轮换密钥的竞态、默认媒体代理设置会改写链接并暴露上游内部域名。

## 决策

- **双监听隔离网关**：`apps/rss-gateway-server` 为单二进制 Go 服务，隔离两个监听端点：
  - 公网 JSON API 仅暴露 `GET /v1/entries`、`GET /v1/sources` 与内部健康探针，仅接受 Bearer Token 认证，禁止 query token 与 CORS。
  - 内网 Feed Proxy 不对外发布，仅接受带 Basic Auth 的 `GET` 请求；入站剥离外部密钥参数后注入当前上游访问密钥，限制同源重定向跳数、响应体积与并发，扫描响应体密钥回显且日志脱敏。
- **密钥隔离原则**：上游访问密钥仅存在于网关环境与发往 RSSHub 的请求中，绝不写入 Miniflux `feed_url` 或网关响应；密钥轮换无需调用 Miniflux 更新接口。
- **Miniflux 只读 + 创建边界**：网关对 Miniflux 仅执行只读查询与 `POST /v1/feeds`，绝不调用 `PUT`、`PATCH` 或 `DELETE`。含直连地址或密钥参数的遗留订阅源通过冲突状态码拦截并要求人工迁移；部署侧强制关闭 Miniflux 媒体代理并允许内网抓取，网关在响应边界 fail-closed 拦截上游域名与密钥反射。
- **分层缓存与资源护栏**：以进程内 L1（TTL/LRU + singleflight + 强 ETag/304）为必需层，可选接入独立 Redis L2（默认关闭，禁止复用上游业务 Redis）并带熔断保护。通过全局并发、上游并发与响应内存预算将容器内存控制在有界范围内。
- **Image-only 发布面**：因运行于既有 `/srv/rsshub` Compose 栈而非仓库统一部署栈，该服务按 ADR-0019 的 `IMAGE_SERVICES` 定位接入 Changesets、镜像构建与 CI Go 检查，不注册进 `DEPLOY_SERVICES` 与在线部署脚本。

## 后果

- 在不依赖升级 Miniflux 的前提下消除密钥日志泄露与刷新写回竞态。
- 内部 Proxy 凭据成为稳定长期凭据，轮换需同步迁移订阅源凭据；当前设计按单实例假设运行。
- 反向代理须保持错误响应透传以保留网关 JSON 错误信封，并仅记录不含查询串的访问日志。
