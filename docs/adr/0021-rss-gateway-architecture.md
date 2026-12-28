# ADR-0021: 共享 RSS 归档网关（`apps/rss-gateway-server`）架构与安全边界

- **Date**: 2026-12-28
- **Status**: 已接受
- **关联文档**：[ADR-0013](./0013-backend-services-architecture.md)、[ADR-0018](./0018-http-api-conventions.md)、[ADR-0019](./0019-backend-services-deployment.md)

## 背景

`/srv/rsshub` 运行着 RSSHub 与 Miniflux 2.3.7 归档栈。直接向客户端暴露 RSSHub 或 Miniflux 存在三类根因问题：

1. Miniflux 2.3.7 的 `RedactedURL` 仅脱敏 `token`/userinfo，不脱敏 `key`，抓取失败时日志会输出带 `RSSHUB_ACCESS_KEY` 的 URL。
2. Miniflux 2.3.7 的 `RefreshFeed` 末尾整行 `UpdateFeed` 会覆盖并发 `PUT /v1/feeds` 修改的 `feed_url`，导致通过 `PUT` 轮换密钥存在竞态。
3. Miniflux 默认 `MEDIA_PROXY_MODE=http-only` 会将 HTTP 媒体链接改写为 Miniflux 域名，暴露上游内部站点。

## 决策

### 1. 无状态 JSON 网关与内网 Feed Proxy 隔离

- 在 `apps/rss-gateway-server`（包名 `@greypan/rss-gateway-server`）实现单二进制 Go 服务，包含两个 listener：
  - 公网 JSON API（默认 `:8086`）：仅提供 `GET /v1/entries` 与内部 `/health/live`、`/health/ready`；仅接受 `Authorization: Bearer <GATEWAY_TOKEN>`，禁止 query token 与 CORS。
  - 内网 Feed Proxy（默认 `:8087`，**不发布到宿主机**）：仅接受 `GET` 与 HTTP Basic Auth（username `rss-gateway`，password `FEED_PROXY_TOKEN`）；剔除入站 `key`/`token` 后注入当前 `RSSHUB_ACCESS_KEY`，内部跟随同源重定向（≤3 跳），扫描响应体密钥回显，限制响应大小与并发，日志不记 query/Authorization/URL。
- `RSSHUB_ACCESS_KEY` 仅存在于 gateway 环境与发往 RSSHub 的上游请求中，绝不写入 Miniflux `feed_url` 或网关响应；轮换 key 只需更新 RSSHub 与 gateway 环境并重启两容器。

### 2. Miniflux 只读 + 创建边界与 Media Proxy 门禁

- 网关对 Miniflux 仅调用 `GET`、`POST /v1/feeds` 与只读 entries 查询（显式 `order=published_at&direction=desc`），**绝不调用 `PUT`/`PATCH`/`DELETE`**。
- 遗留 feed（直连 RSSHub/公网 origin 或含 `key`/`token`）通过 `409 source_migration_required` 与 `preflight.sh` 拦截，要求人工迁移；外部其他 origin 的 feed 仅按 `ignored` 跳过。
- 部署前置强制 Miniflux `MEDIA_PROXY_MODE=none` 与 `FETCHER_ALLOW_PRIVATE_NETWORKS=1`、RSSHub 未开启 `ALLOW_USER_SUPPLY_UNSAFE_DOMAIN`、并停用旧公网 `rsshub.conf`/`miniflux.conf`；网关另在响应边界 fail-closed 扫描 Miniflux origin 与配置密钥反射。

### 3. 缓存、并发与内存预算

- L1 进程内 TTL/LRU + singleflight + 强 ETag/304 为必需层；可选独立 Redis L2（`REDIS_URL`，默认关闭，禁止连接 `rsshub-redis`）采用 `RSGW2\n` + SHA-256 envelope、Lua 服务端长度门禁与熔断器。
- 通过 `MAX_CONCURRENT_REQUESTS`（32）、`RESPONSE_MEMORY_BUDGET`（48 MiB）、`MAX_CONCURRENT_SOURCE_REQUESTS`（2）、`FEED_PROXY_MAX_CONCURRENCY`（2）、`MAX_CONCURRENT_L2_REQUESTS`（2）与 8 MiB/10 MiB 响应上限，将保守峰值控制在容器 `256m` / `GOMEMLIMIT=190MiB` 内（HTTP/2 并发由 Go 侧限制，Nginx `limit_conn` 仅作辅助）。

### 4. Image-only 发布面（对 ADR-0019 的扩展）

- `rss-gateway-server` 运行于 `/srv/rsshub` 既有 Compose 栈，因此定位为 **image-only** 服务：
  - 纳入 Changesets（`allowedPrivateVersioned`）、`backend-images.yml`（多架构 GHCR 镜像与 `<service>/vX.Y.Z` tag）与 `ci.yml` 的 Go lint scope。
  - `backend-verify.yml` 拆分 `IMAGE_SERVICES` 与 `DEPLOY_SERVICES`：所有 `apps/*-server/Dockerfile` 必须登记在 `IMAGE_SERVICES` 与 `backend-images.yml`；仅 `DEPLOY_SERVICES` 额外校验 `backend-deploy.yml`、`deploy/scripts/deploy-remote.sh` 与 `deploy/compose.yaml`。
  - 不接入 `/srv/mono-backend` 的在线部署流水线。

## 后果

- 彻底规避 Miniflux 2.3.7 日志泄密与刷新覆盖 `PUT` 的根因缺陷，且不依赖升级 Miniflux。
- `FEED_PROXY_TOKEN` 成为稳定内部凭据，变更需迁移 feed 凭据；当前方案按单实例部署假设设计。
- 生产 Nginx 需保持 `proxy_intercept_errors off` 以透传网关自身 JSON 502/503 错误信封，并仅记录 `$request_method $uri`。
