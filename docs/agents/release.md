# 发布与 Changesets 边界

合并与发布均须按 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进) 取得用户授权；CI 门控接线见 [`ci.md`](./ci.md)。

## 全局 `0.x` 测试版规则（三轨共用）

判定任何包的 bump 级别前，先检查目标 `package.json` 的当前主版本：

- **`0.x`（测试版）**：禁止自动声明 `major` 跨到 `1.0.0`。只有**用户显式授权转为正式版（GA）**时，才声明 `major` 升至 `1.0.0`。
  - `0.x` 期间若出现原本满足 `major` 条件的变更（破坏性 API / 破坏契约 / 产品整体重做），统一记为 **`minor`**，并在 changeset 正文开头标注 **`BREAKING:`**。
  - 新增公开 npm 包通过 `pnpm publish-new-pack` 首次发布固定从 **`0.1.0`** 起步。
- **`>=1.0.0`（正式版）**：直接按下表对应轨道的 `major` / `minor` / `patch` 判定。

## 三轨版本号定级矩阵

### Packages 轨道（公开 npm 包）

比较基线：**最新已发布 tag**（格式 `<pkg-name>@<version>`，如 `@greypan/web-ui@17.3.0`；尚未发版的新包走 `0.1.0` 首次发布）。按顺序命中第一条即止：

| 层级        | 判定条件                                                      | 典型示例                                                                   |
| :---------- | :------------------------------------------------------------ | :------------------------------------------------------------------------- |
| **`major`** | 调用方 API breaking change（`>=1.0.0`；`0.x` 见上方全局规则） | 删除或重命名公开组件、属性、事件、导出子路径或导出符号；签名或语义不兼容   |
| **`minor`** | 功能或样式变化，调用方 API 不变                               | 新增组件/属性/事件/Token/子路径/内置图标；样式、色值、间距、阴影、动效变化 |
| **`patch`** | bug 修复或内部重构，调用方 API 不变，且功能与样式均不变       | 修复焦点恢复、修复边界崩溃、清理或拆解内部模块、无行为变化依赖维护         |

- 以最新已发布 tag 的公开 `exports` 与导出符号为准判定 API 兼容性；无已知外部消费者时仍按 `major` 处理。

### Desktop App 轨道（Interweave）

| 层级        | 判定条件                                            | 典型示例                                                   |
| :---------- | :-------------------------------------------------- | :--------------------------------------------------------- |
| **`major`** | 产品完全焕然一新（`>=1.0.0`；`0.x` 见上方全局规则） | 整体信息架构、视觉体系或核心存储范式破坏性重做             |
| **`minor`** | 大功能                                              | 文件系统实时监听、系统托盘与轻量模式、重要新能力模块       |
| **`patch`** | bug 修复、小功能                                    | 剪贴板复制、列表滚动位置记忆、体验打磨、性能优化、修复竞态 |

### Backend Service 轨道（`apps/*-server`）

纯后端容器服务按**契约兼容性与部署/回滚风险**定级：

| 层级        | 判定条件                                                  | 典型示例                                                                                                            |
| :---------- | :-------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| **`major`** | 破坏契约或不可原地回滚（`>=1.0.0`；`0.x` 见上方全局规则） | 未并存的路由/字段/错误码删改、不可逆 Schema 变更（删列/改类型）、新增无默认值必填环境变量、变更端口/健康检查/卷路径 |
| **`minor`** | 向后兼容的新能力                                          | 新增 HTTP/gRPC 接口、新增可选字段、新增带默认值的可选环境变量、Expand-only 增量迁移（新表、可空/带默认值列、索引）  |
| **`patch`** | 契约不变、运维零介入、可原地无痛回滚                      | bug 修复、性能优化、日志/指标增强、安全加固、依赖更新、纯内部重构（仍须升 `patch` 产出新镜像 tag 以支持灰度与回滚） |

- 涉及新增环境变量、数据库迁移或 `deploy/` 配置变更时，在 changeset 正文末尾附 `Ops:` 或 `Migration:` 说明前置条件与回滚注意项。

## Changesets

- **版本化范围**：参与版本管理与 CHANGELOG 生成的对外交付物以 [`.changeset/config.json`](../../.changeset/config.json) 为准（未列入 `ignore` 的公开 npm 包、桌面端应用与 `apps/*-server` 后端服务，清单见 [`ARCHITECTURE.md`](../../ARCHITECTURE.md)）；严禁在 changeset 中声明位于 `ignore` 表的内部私有包或 demo。
- **空壳 changeset 边界**：仅改内部私有包、独立 demo、docs、test、chore、根配置或注释（未改变上述对外交付物的用户可见行为）时，写空壳 changeset（正文仅两行 `---`，**不写任何正文**）。新增公开 npm 包通过 `pnpm publish-new-pack` 完成首次 `0.1.0` 发版的 PR 同理使用空壳 changeset，避免合入 `main` 后被 Changesets 重复升版。
- **一包一文件与视角隔离**：每个非空壳 `.changeset/*.md` 的 frontmatter 只声明 1 个包（由 `check-changeset` 机检拦截），跨包联动 PR 拆分为多个独立文件；正文只描述目标包自身变化（公开 npm 包的 changeset 只写该包自身契约与行为，`@greypan/interweave` 与各后端服务只写自身对外变化）。
- **英文叙述与终态同步**：非空壳 changeset 正文用英文撰写（行内代码、代码块与单行短引号包裹的 UI 原文字面量如 `"批量导入"` 允许保留原文），交付前核对与最终实现一致。
- **提交前完成判据**：
  1. 若涉及公开 npm 包，对比最新已发布 tag 与 `git diff`，确认本次删改的每一项公开 `exports` 子路径与导出符号都已逐项写入对应包的 changeset 正文。
  2. 运行 `pnpm run check-changeset --base <sha> --head <sha>` 通过机检（`main` 已有文件、删除文件或未提交文件均不构成声明）。

## 多语言 README

公开 npm 包同时维护 `README.md` 与 `README.CN.md` 并互相链接；私有包/应用只要存在译文也须双向互链（由 `readme-locales` 门禁守护）。

## npm、Wails 与后端容器发布边界

- **首次发布新公开包**：使用 `pnpm publish-new-pack <package-dir-name>` 完成 `0.1.0` 首次发布（不直接运行 `npm publish`）；后续发布统一走版本 PR 与 [`npm-publish.yml`](../../.github/workflows/npm-publish.yml)。
- **npm release-notes 取舍**：`publish` 成功即创建 GitHub Release，不轮询 npm registry 可见性；重跑按当前 merge commit 幂等跳过已存在且同 SHA 的 published release，指向其它 SHA 或 draft 时失败。
- **Wails desktop release 不可自动重建**：native build 前只读核对 release 不存在且 tag 为空或指向当前 merge SHA；`publish` 阶段若 release 已创建后失败，重跑会被拒绝，须人工核对 tag、release 与资产后处置。
- **后端容器发布与部署解耦**：版本 PR 合入 `main` 后由 [`backend-images.yml`](../../.github/workflows/backend-images.yml) 仅推送纯 SemVer GHCR 镜像（`X.Y.Z` 及最高稳定版 `latest`）并幂等创建 `<service>/vX.Y.Z` annotated tag 与 GitHub Release；生产上线与按 tag 回滚统一通过 [`backend-deploy.yml`](../../.github/workflows/backend-deploy.yml) 手动触发。
- **Interweave 独立扩展包发布**：`apps/interweave/extensions/<dir-name>/` 下的独立扩展包（npm 包名统一为 `@greypan/interweave-ext-<dir-name>`，属于内部私有包，在 `scripts/policies/changeset-ignore-coverage.mjs` 中通过 `allowedPrivateVersioned` 通配项 `@greypan/interweave-ext-*` 显式放行参与 Changesets 版本管理，且不命中公开包 `@greypan/interweave-extension-sdk`）以各自 `package.json` 版本为单一真相，并通过 `apps/interweave/scripts/sync-extension-versions.mjs` 强制与 `manifest.json` 同步。版本变更合入 `main`（或手动触发）后，由 [`extensions-release.yml`](../../.github/workflows/extensions-release.yml) 打包并幂等创建 `ext/<manifest.id>/v<version>` annotated tag 与 GitHub Release（纯前端产出 `<manifest.id>-v<version>.zip`，含 Go 后端按 5 个目标平台产出 `<manifest.id>-v<version>-<os>-<arch>.zip`）。
