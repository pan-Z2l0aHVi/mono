# Mono Agent Entry

pnpm + Turborepo monorepo（索引见 [`ARCHITECTURE.md`](ARCHITECTURE.md)）。以源码、`package.json`、配置和测试为准；[ADR](docs/adr/README.md) 仅作架构参考，不作硬约束。

## 硬边界

- **工具链外壳**：未激活 mise 的 shell 执行 turbo 或被钉工具（node/pnpm/go/wails3）须用 `mise exec --` 包装（例外见 [environment.md](docs/agents/environment.md#mise-exec缓存与排障)）。
- **禁止手改入库生成物**：仅通过对应 generator 重生；清单与入口见 [`generated-artifacts.md`](docs/agents/generated-artifacts.md)。
- **隔离与安全**：一任务一独立 worktree（禁止在主工作区 `git switch/checkout/stash/reset/clean`）；不读写 `.env*`/凭证，不改 `.npmrc`/`.mise.toml` 的 registry/mirror 或 Git 配置；**禁止调大 timeout 或重试上限让检查变绿**。
- **架构与语言**：工作区依赖保持有向无环（`@greypan/js-kit` 为基础包，共享行为优先 [`plugin-system`](packages/js-kit/src/plugin-system/) 组合而非 class 继承）；本仓指令文档与自撰 skill 用中文（技术标识/命令/路径保留英文），`.agents/skills-vendored/` 保持上游原文。
- **授权边界**：独立 worktree 内的只读调查、本地构建/测试/lint/修复可直接自主完成。执行 `gh pr create` / `gh pr merge`、处置 PR 审查发现、force-push、发布、改依赖或 CI workflow、不可逆删除前，先读 [`workflow.md`](docs/agents/workflow.md#授权边界与-pr-自动跟进) 与 [`review.md`](docs/agents/review.md)。

## 按任务加载（仅命中对应分支时读取）

<!-- prettier-ignore -->
| 任务分支 | 按需读取 |
| --- | --- |
| 构建、打包、demo dev、lint 盲区、CI 门控与缓存 | [build.md](docs/agents/build.md)、[ci.md](docs/agents/ci.md) |
| 入库生成物重生与审查滤除 | [generated-artifacts.md](docs/agents/generated-artifacts.md) |
| 推送前门禁、浏览器/原生冒烟与资源回收 | [verification.md](docs/agents/verification.md) |
| **写/改复杂异步、UI 或契约测试前（即时加载）** | [test-authoring](.agents/skills/test-authoring/SKILL.md) |
| **修改既有公开包导出/属性/事件/发布字段时**（单包内部重构/无下游私有包新建跳过） | [monorepo-change-impact](.agents/skills/monorepo-change-impact/SKILL.md) |
| 设计或消费外部 HTTP/JSON 接口 | [ADR-0018](docs/adr/0018-http-api-conventions.md) |
| 提 PR、授权边界、提交规范、PR 自动跟进与审查 | [workflow.md](docs/agents/workflow.md)、[review.md](docs/agents/review.md) |
| 新增/修改 `.changeset/*.md`、semver 定级或发布 | [release.md](docs/agents/release.md) |
| Worktree 初始化、mise/缓存、依赖放置与脚本规范 | [environment.md](docs/agents/environment.md)、[scripts-and-commands.md](docs/agents/scripts-and-commands.md) |

作用域规则（按路径自动/按需加载）：[ui-style.md](.agents/rules/ui-style.md)、[docs-style.md](.agents/rules/docs-style.md)、[testing.md](.agents/rules/testing.md)。
