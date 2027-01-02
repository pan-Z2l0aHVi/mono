# `@greypan/rss-gateway-server`

客户端无状态的共享 RSS 归档 JSON 网关：将 `/srv/rsshub` 上的 RSSHub + Miniflux 栈包装为统一的 `GET /v1/entries` JSON API，并通过进程内 `feedproxy` 隔离 `RSSHUB_ACCESS_KEY`。

详见架构决策记录 [ADR-0021](../../docs/adr/0021-rss-gateway-architecture.md)。

## 核心能力与安全边界

- **HTTP API**：`GET /v1/entries?source=<route>&limit=<1..200>&offset=<0..1000000>&after_id=<0..int64>&changed_after=<0..253402300799>&include_content=<true|false>`，仅接受 `Authorization: Bearer <GATEWAY_TOKEN>`（禁止 query token、不支持 CORS/OPTIONS）。
  - 响应除 `entries`/`total`/`limit`/`offset` 外包含 `has_more` 与 `max_entry_id`（空页时强制 `has_more: false`、`max_entry_id: 0`，调用方仅在 `max_entry_id > 0` 时推进游标）。
  - 显式传入 `after_id` 或 `changed_after` 时自动切至 `order=id&direction=asc` 游标模式并绕过 L1/L2 缓存（保留 `singleflight` 与 `ETag`/`304`）；`after_id` 与 `offset > 0` 互斥（HTTP 400）。
  - `include_content=false` 省略每条 `entry.content` 以缩减出站体积（上游 Miniflux 响应仍受 `MAX_UPSTREAM_BODY_BYTES` 约束）；并发游标同步建议控制在 `≤ MAX_CONCURRENCY` 并遵循 `503 + Retry-After` 退避。
- **源发现与搜索 API**：`GET /v1/sources?q=<keyword>&limit=<1..100>&offset=<0..1000000>`，沿用相同的 Bearer 鉴权、严格 query 校验与强 `ETag`/`304` 语义。
  - 每张卡片仅返回 `{ source, title, description?, platform, site_url? }`（不暴露内部来源、归档状态或上游 `feed_url`）；`source` 为规范相对路径（如 `/zhihu/hot`），可直接透传至 `GET /v1/entries?source=...`（注：`GET /v1/entries` 响应体中 `source` 为完整公开 URL，两者均被规范化器接受）。
  - 发现目录在进程内组合三层数据并按 `精选种子 > Miniflux 活跃规范源 > 内网 RSSHub /api/namespace` 合并去重：支持 `CATALOG_SEED_DIR` 只读目录覆盖/追加及 `CATALOG_REFRESH_INTERVAL`（默认 `6h`）、`CATALOG_NAMESPACE_MAX_BYTES`（默认 `16 MiB`，上限 `24 MiB`）、`CATALOG_NAMESPACE_TIMEOUT`（默认 `15s`）可选配置，流式拉取 `/api/namespace` 并自动过滤 `antiCrawler`、`requirePuppeteer`、`nsfw`、必填 `requireConfig` 与带参路由。
- **内网 Feed Proxy**：与网关同二进制，监听 `FEED_PROXY_ADDR`（默认 `:8087`，不发布宿主机），校验 Basic Auth（username `rss-gateway` / password `FEED_PROXY_TOKEN`），剔除入站 `key`/`token` 后注入当前 `RSSHUB_ACCESS_KEY`，内部跟随同源重定向（≤3 跳），扫描响应体回显并限制大小与并发。
- **Miniflux 集成**：仅调用 `GET`、`POST /v1/feeds` 与只读 entries 查询，绝不调用 `PUT`/`PATCH`/`DELETE`，避免 Miniflux 2.3.7 后台刷新覆盖 `feed_url` 的竞态。
- **缓存与预算**：L1 内存 TTL/LRU + singleflight + 强 ETag/304；可选独立 Redis L2（`REDIS_URL`，默认关闭，禁止连接 `rsshub-redis`），带 Lua 原子长度检查、envelope 完整性校验与熔断器。
- **发布面**：image-only 服务，由 `backend-images.yml` 发布至 `ghcr.io/pan-z2l0ahvi/mono/rss-gateway-server`，不纳入 `backend-deploy.yml` / `deploy/compose.yaml`。

## 本地开发与测试

```bash
cd apps/rss-gateway-server
go test -race -count=1 ./...
go build -o bin/rss-gateway-server ./cmd/server
```

## `/srv/rsshub/compose.yaml` 服务样例

```yaml
services:
  gateway:
    container_name: gateway
    image: ghcr.io/pan-z2l0ahvi/mono/rss-gateway-server:0.1.0
    restart: unless-stopped
    networks:
      - rssnet
    ports:
      - '127.0.0.1:8086:8086' # 绝不发布 8087
    depends_on:
      - miniflux
    environment:
      APP_ENV: production
      HTTP_ADDR: ':8086'
      FEED_PROXY_ADDR: ':8087'
      MINIFLUX_BASE_URL: 'http://miniflux:8080'
      MINIFLUX_PUBLIC_BASE_URL: 'https://read.greypan.com'
      RSSHUB_BASE_URL: 'http://rsshub:1200'
      FEED_PROXY_BASE_URL: 'http://gateway:8087'
      PUBLIC_BASE_URL: 'https://rss.greypan.com'
      GOMEMLIMIT: '190MiB'
    env_file:
      - .env.gateway # 存放 MINIFLUX_API_TOKEN / RSSHUB_ACCESS_KEY / FEED_PROXY_TOKEN / GATEWAY_TOKEN
    stop_grace_period: 25s
    mem_limit: 256m
    pids_limit: 128
    read_only: true
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    healthcheck:
      test: ['/server', 'healthcheck']
      interval: 30s
      timeout: 3s
      retries: 3
    logging:
      driver: json-file
      options:
        max-size: '10m'
        max-file: '5'
```

可选独立 Redis L2 服务（**禁止复用 `rsshub-redis`**）：

```yaml
gateway-redis:
  image: redis:7-alpine
  command:
    ['redis-server', '--save', '', '--appendonly', 'no', '--maxmemory', '128mb', '--maxmemory-policy', 'allkeys-lru']
  networks:
    - rssnet
```

## 上线前置检查、轮换与回滚

1. 在 Miniflux 创建专用 API Key（description: `rss-gateway`），写入服务器受控 env 文件。
2. 运行前置检查（验证 `FETCHER_ALLOW_PRIVATE_NETWORKS=1`、`MEDIA_PROXY_MODE=none`、`ALLOW_USER_SUPPLY_UNSAFE_DOMAIN` 未开启、8087 未发布宿主机、无遗留 feed、旧公网 `rsshub.conf`/`miniflux.conf` 已停用）：
   ```bash
   MINIFLUX_BASE_URL=http://127.0.0.1:8085 \
   MINIFLUX_API_TOKEN=... \
   FEED_PROXY_BASE_URL=http://gateway:8087 \
   KNOWN_RSSHUB_ORIGINS=http://rsshub:1200,https://rss.greypan.com \
   bash apps/rss-gateway-server/scripts/preflight.sh
   ```
3. 部署 `deploy/nginx-rss-greypan.conf`（保持 `proxy_intercept_errors off`），执行 `nginx -t && nginx -s reload`，并删除/停用旧 `rsshub.conf` 与 `miniflux.conf` 公网站点。
4. 运行部署后冒烟与日志泄漏扫描：
   ```bash
   GATEWAY_BASE_URL=https://rss.greypan.com \
   GATEWAY_TOKEN=... \
   SMOKE_SOURCE=/bilibili/popular/all?limit=5 \
   MINIFLUX_PUBLIC_ORIGIN=https://read.greypan.com \
   bash apps/rss-gateway-server/scripts/smoke.sh
   ```
5. 维护窗口演练：临时使 RSSHub 不可达并触发一次刷新，扫描 `gateway`/`miniflux`/`rsshub` 日志确认均无 `key=` 或配置密钥。
6. **`RSSHUB_ACCESS_KEY` 轮换**：同步更新 RSSHub 与 gateway 环境变量并重启两容器；Miniflux `feed_url` 不含 key，无需修改或调用 `PUT`。
7. **遗留 feed 迁移**：若 `preflight.sh` 报出 legacy feed ID，先在 Miniflux 禁用对应 feed 并等待超过抓取超时，再更新为 `http://gateway:8087/...` 与 Basic 凭据，复核后启用（不删除 feed/entries）。
8. **高风险操作说明**：`FEED_PROXY_TOKEN` 为稳定内部凭据，变更需同步迁移所有 Miniflux feed 的 Basic Auth 密码；当前仅支持单实例部署假设。
9. **备份与回滚**：网关与 feed proxy 无持久化状态，权威数据仍在 Miniflux PostgreSQL（现有 `rsshub-pg-backup.timer` 不变）；Redis L2 可随时清空。回滚仅需停止 `gateway` 并恢复旧 Nginx 站点 reload，不丢失历史归档。
