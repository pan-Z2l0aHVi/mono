# Mono 架构地图

> 稳定拓扑与发布/私有边界速查；具体依赖与脚本以各包 `package.json` 与源码为准。

## Workspace 索引

| 路径                                                                                         | 包名                                       | 发布面   | 角色                                                                                        |
| -------------------------------------------------------------------------------------------- | ------------------------------------------ | -------- | ------------------------------------------------------------------------------------------- |
| [`packages/js-kit`](packages/js-kit)                                                         | `@greypan/js-kit`                          | 公开 npm | 平台无关运行时工具与 plugin system                                                          |
| [`packages/browser-kit`](packages/browser-kit)                                               | `@greypan/browser-kit`                     | 公开 npm | 浏览器能力（DOM、storage、file、tracker、history-nav）                                      |
| [`packages/icons`](packages/icons)                                                           | `@greypan/icons`                           | 公开 npm | 可按需 Tree Shaking 的 Iconify 图标数据模块（含 `@greypan/icons/vite` 开发期插件）          |
| [`packages/web-ui`](packages/web-ui)                                                         | `@greypan/web-ui`                          | 公开 npm | Lit Web Components、tokens、overlay、框架类型                                               |
| [`packages/unplugin-web-components`](packages/unplugin-web-components)                       | `@greypan/unplugin-web-components`         | 公开 npm | Vite/Webpack 模块转换与 Vite HTML 注入                                                      |
| [`packages/deps-reload`](packages/deps-reload)                                               | `@greypan/deps-reload`                     | 公开 npm | 开发期 workspace `dist` watcher                                                             |
| [`packages/tsconfig`](packages/tsconfig)                                                     | `@greypan/tsconfig`                        | 内部私有 | 共享 TypeScript profiles（无构建步骤）                                                      |
| [`packages/app-scrollbars`](packages/app-scrollbars)                                         | `@greypan/app-scrollbars`                  | 内部私有 | app 级 OverlayScrollbars 配置与 macOS 主题（与 `web-ui` 并列、互不依赖）                    |
| [`packages/asset-cdn`](packages/asset-cdn)                                                   | `@greypan/asset-cdn`                       | 内部私有 | 应用共享资产 CDN URL 拼装、安全校验与响应式分桶选档工具                                     |
| [`packages/md-to-meta`](packages/md-to-meta)                                                 | `@greypan/md-to-meta`                      | 内部私有 | 通用 markdown 结构化引擎、Vite 插件与 headless CLI                                          |
| [`packages/wuchale-vue`](packages/wuchale-vue)                                               | `@greypan/wuchale-vue`                     | 内部私有 | wuchale Vue SFC 国际化编译器适配                                                            |
| [`packages/doc-demo-kit`](packages/doc-demo-kit)                                             | `@greypan/doc-demo-kit`                    | 内部私有 | 文档站共享状态机、语料契约与导航纯逻辑                                                      |
| [`packages/codeblock-sandbox`](packages/codeblock-sandbox)                                   | `@greypan/codeblock-sandbox`               | 公开 npm | 框架无关同源 iframe 代码块沙箱（Host 状态机、Guest 引导与 Vite 插件）                       |
| [`packages/http`](packages/http)                                                             | `@greypan/http`                            | 内部私有 | 零框架 HTTP（Ky v2）、SSE/NDJSON 流式、Zod v4 分级校验与 TanStack Query v5 核心层           |
| [`packages/route-progress`](packages/route-progress)                                         | `@greypan/route-progress`                  | 内部私有 | 框架无关路由跳转进度状态机                                                                  |
| [`packages/monorepo-kit`](packages/monorepo-kit)                                             | `@greypan/monorepo-kit`                    | 内部私有 | 门禁原子实现与仓库编排（`vp pack` 产出 `dist/` 供根脚本与 Vite 消费）                       |
| [`packages/pi-rex-orchestrator`](packages/pi-rex-orchestrator)                               | `@greypan/pi-rex-orchestrator`             | 内部私有 | Pi 扩展，由 Pi 的 jiti 直接加载 `src/`                                                      |
| [`packages/interweave-extension-sdk`](packages/interweave-extension-sdk)                     | `@greypan/interweave-extension-sdk`        | 公开 npm | Interweave 扩展开发契约、主题令牌与宿主共享运行时白名单                                     |
| [`apps/react-web-ui-demo`](apps/react-web-ui-demo)                                           | `@greypan/react-web-ui-demo`               | 私有应用 | `web-ui` React 文档与集成预览站                                                             |
| [`apps/vue-web-ui-demo`](apps/vue-web-ui-demo)                                               | `@greypan/vue-web-ui-demo`                 | 私有应用 | `web-ui` Vue 文档与集成预览站                                                               |
| [`apps/dev-kit-demo`](apps/dev-kit-demo)                                                     | `@greypan/dev-kit-demo`                    | 私有应用 | 非 `web-ui` 公开包文档与交互示例站                                                          |
| [`apps/interweave`](apps/interweave)                                                         | `@greypan/interweave`                      | 私有应用 | Wails 3 桌面应用 Go host                                                                    |
| [`apps/interweave/frontend`](apps/interweave/frontend)                                       | `@greypan/interweave-frontend`             | 私有应用 | Interweave Vue WebView 前端                                                                 |
| [`apps/interweave/extensions/text-editor`](apps/interweave/extensions/text-editor)           | `@greypan/interweave-ext-text-editor`      | 私有扩展 | Interweave 内置纯文本编辑器独立扩展包（`builtin.document-editor`）                          |
| [`apps/interweave/extensions/code-editor`](apps/interweave/extensions/code-editor)           | `@greypan/interweave-ext-code-editor`      | 私有扩展 | Interweave 内置 CodeMirror 6 代码编辑器独立扩展包（`builtin.code-editor`）                  |
| [`apps/interweave/extensions/rich-text-editor`](apps/interweave/extensions/rich-text-editor) | `@greypan/interweave-ext-rich-text-editor` | 私有扩展 | Interweave 内置 Lexical Core 富文本 Markdown 编辑器独立扩展包（`builtin.rich-text-editor`） |
| [`apps/interweave-demo`](apps/interweave-demo)                                               | `@greypan/interweave-demo`                 | 私有应用 | Interweave 纯浏览器交互演示站（GitHub Pages / iframe 嵌入）                                 |
| [`apps/official-website`](apps/official-website)                                             | `@greypan/official-website`                | 私有应用 | Interweave 产品官网（GitHub Pages 部署，内嵌 `interweave-demo` 体验）                       |
| [`apps/user-server`](apps/user-server)                                                       | `@greypan/user-server`                     | 私有后端 | 生态级用户与认证中心（Gin HTTP、gRPC、PostgreSQL）                                          |
| [`apps/analytics-server`](apps/analytics-server)                                             | `@greypan/analytics-server`                | 私有后端 | 产品分析采集、清洗、聚合与查询服务（Gin HTTP、PostgreSQL）                                  |
| [`apps/rss-gateway-server`](apps/rss-gateway-server)                                         | `@greypan/rss-gateway-server`              | 私有后端 | 共享 RSS 归档 JSON 网关（Gin HTTP、内网 feed proxy、image-only 发布）                       |

## 边界分工

- **发布与版本**：仅上表标为「公开 npm」的包发布到 npm；Changesets 版本管理与 CHANGELOG 覆盖公开 npm 包、桌面应用与后端服务，其余内部私有包与 demo 位于 [`.changeset/config.json`](.changeset/config.json) 的 `ignore` 中，具体名单与边界见 [`docs/agents/release.md`](docs/agents/release.md)。`apps/*` 均不是公共 API 权威来源。
- **后端服务**：统一扁平建包于 `apps/<product>-server/`（产品专属服务）与 `apps/<func>-server/`（公共服务），各自维护独立 `go.mod` 并以薄 `package.json` 接入 pnpm/Turborepo，详见 [ADR-0013](docs/adr/0013-backend-services-architecture.md)。
- **脚本与门禁**：根 `scripts/` 只放薄入口与 Node 启动前 bootstrap helper，判定实现集中在 `packages/monorepo-kit`；政策检查只读，不改源码或 Git index。
- **自撰 Skills**：位于 [`skills/`](skills)，通过 GitHub 分发（不走 npm），见 [`skills/README.md`](skills/README.md)。
