# 发布与 Changesets 边界

合并与发布须按 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进) 取得用户授权；CI 门控见 [`ci.md`](./ci.md)。

## 全局 `0.x` 测试版规则（三轨共用）

判定 bump 级别前先检查目标 `package.json` 的当前主版本：

- **`0.x`（测试版）**：禁止自动升 `major` 到 `1.0.0`（除非用户显式授权 GA）；破坏性变更统一标 **`minor`** 并在 changeset 正文开头写 **`BREAKING:`**。新公开 npm 包经 `pnpm publish-new-pack` 固定从 **`0.1.0`** 起步。
- **`>=1.0.0`**：按下表三轨定级。

## 三轨版本号定级矩阵

| 轨道                                       | `major`（`0.x` 见上）                                                                  | `minor`                                                  | `patch`                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Packages**（对比最新 `<pkg>@<ver>` tag） | 删除/重命名公开组件、属性、事件、子路径或导出符号；签名/语义不兼容（无外部消费者也算） | 新增公开能力，或样式/色值/间距/动效变化（API 不变）      | bug 修复或内部重构（API、功能、样式均不变）                                                         |
| **Desktop App（Interweave）**              | 信息架构、视觉体系或存储范式破坏性重做                                                 | 大功能模块（如实时监听、托盘、扩展中心）                 | bug 修复、小功能、体验打磨、性能优化                                                                |
| **Backend Service（`apps/*-server`）**     | 破坏契约或不可原地回滚（删改路由/字段、删列、无默认值必填 env、改端口/健康检查）       | 向后兼容新能力（新接口、可选字段/env、Expand-only 迁移） | 契约不变可原地回滚（bug/性能/依赖/内部重构）；涉及 env/迁移/`deploy/` 末尾附 `Ops:` 或 `Migration:` |

## Changesets

- **版本化范围**：以 [`.changeset/config.json`](../../.changeset/config.json) 为准（未进 `ignore` 的公开 npm 包、Interweave、独立扩展 `@greypan/interweave-ext-*` 与 `apps/*-server`）；严禁声明 `ignore` 内的内部私有包或 demo。
- **空壳 changeset**：仅改内部私有包、demo、docs、test、chore、根配置，或通过 `pnpm publish-new-pack` 首次发布 `0.1.0` 新公开包的 PR，写空壳 changeset（仅两行 `---`，无正文）。
- **一包一文件 + 英文正文**：非空壳 `.changeset/*.md` frontmatter 只声明 1 个包（跨包拆多文件）；正文用英文只写该包自身变化（行内代码、代码块与单行短引号 UI 原文字面量可保留原文）。
- **提交前核对**：公开包对比最新已发布 tag 确保所有删改的 `exports`/导出符号均写入正文，并运行 `pnpm run check-changeset --base <sha> --head <sha>` 通过。

## 多语言 README 与发布平面边界

- **多语言 README**：公开 npm 包同时维护 `README.md` 与 `README.CN.md` 并互链；私有包/应用只要有译文也须互链（`readme-locales` 门禁守护）。
- **npm**：新公开包用 `pnpm publish-new-pack <dir>` 首发 `0.1.0`（勿直跑 `npm publish`）；后续走 [`npm-publish.yml`](../../.github/workflows/npm-publish.yml)，按 merge SHA 幂等创建 GitHub Release。
- **Wails**：不可自动重建；若 release 已创建后失败，重跑会被拒绝，须人工核对 tag/release/资产。
- **后端容器**：[`backend-images.yml`](../../.github/workflows/backend-images.yml) 仅推纯 SemVer GHCR 镜像并建 `<service>/vX.Y.Z` tag/Release；生产部署与回滚走 [`backend-deploy.yml`](../../.github/workflows/backend-deploy.yml) 手动触发（仅 `main`、`production` 环境），先用 `dry_run` 做只读预检再正式部署；改动 `deploy/` 脚本或配置的 PR 由 [`backend-verify.yml`](../../.github/workflows/backend-verify.yml) 的 `deploy-dry-run` job 在一次性 runner 上真实演练引导、部署、回滚与 vhost（缺少已发布 tag 时该 job 跳过）。
- **Interweave 独立扩展**：`apps/interweave/extensions/<dir>/`（`@greypan/interweave-ext-<dir>`，由 `changeset-ignore-coverage.mjs` 放行版本管理）以 `package.json` 版本为单一真相并经 `apps/interweave/scripts/sync-extension-versions.mjs` 同步 `manifest.json`；合入 `main` 后由 [`extensions-release.yml`](../../.github/workflows/extensions-release.yml) 打包并创建 `ext/<manifest.id>/v<version>` tag/Release。
