# rss-gateway-server

客户端无状态的共享 RSS 归档 JSON 网关（`@greypan/rss-gateway-server`）。架构与安全边界见 [ADR-0021](../../docs/adr/0021-rss-gateway-architecture.md)，HTTP API 错误信封遵循 [ADR-0018](../../docs/adr/0018-http-api-conventions.md)。

## 核心不变量

- **凭据隔离**：`RSSHUB_ACCESS_KEY` 仅存在于 gateway 环境与发往 RSSHub 的上游请求中；Miniflux `feed_url` 指向内网 feed proxy（`:8087`，不发布宿主机），不含任何密钥。
- **Miniflux 只读 + 创建边界**：网关只调用 `GET`、`POST /v1/feeds` 与只读 entries 查询，**绝不调用 PUT/PATCH/DELETE**。
- **Image-only 发布面**：仅构建并发布 GHCR 多架构镜像，不接入 `backend-deploy.yml` / `deploy/compose.yaml`。
- **零外部依赖测试**：默认 `go test -race -count=1 ./...` 必须在无外部 Redis / Miniflux / RSSHub 环境下全绿（使用 `httptest` 与 `miniredis`）。
