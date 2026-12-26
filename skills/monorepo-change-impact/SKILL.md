---
name: monorepo-change-impact
description: 修改既有公开包导出/符号、组件属性或事件、框架类型适配、package.json 发布字段、跨 workspace 运行时契约，或评审 breaking change / changeset semver 定级时调用；单包内部重构或无下游消费者的独立私有包新建跳过。
---

# Monorepo Change Impact

仅当改动影响既有公开包契约或跨 workspace 可观察行为时执行；单包纯内部重构，或尚无其他 workspace 消费的新建独立私有包（`private: true`）跳过。

## 1. 运行确定性查询（跳过手算依赖图与门禁清单）

以下脚本自包含（仅依赖 Node 18+ 内置模块，稀疏态自动从 Git 索引补读隐藏 manifest）；若载荷已预注入可信摘要（如 CI PR 审查），直接复用不重复跑：

```sh
node .agents/skills/monorepo-change-impact/repo-query.mjs verify [--json] [--base <git-ref> | --staged | --worktree] <changed-path>...
node .agents/skills/monorepo-change-impact/repo-query.mjs contract [--json] <scoped-package-name>
node .agents/skills/monorepo-change-impact/repo-query.mjs contract-diff [--json] --base <git-ref>
```

- `verify` 权威输出直接/传递 `affectedWorkspaces`、`risk`、`requiredEvidence`（含 `md-to-meta` demo 生成物与跨语言契约）及 `verification` 门禁命令。
- `contract` 权威输出目标包当前 `version`、`semverPolicy`（含 `0.x` vs `>=1.0.0` 定级规则）、`exports`/`peerDependencies`/`sideEffects`、`directConsumers`/`transitiveConsumers` 与 `publishedConsumers`。
- 仅存在真实 git diff 时跑 `contract-diff`；**manifest 无 diff 绝不等于源码无 breaking change**。

## 2. 稀疏安全检索与源码核实

- **全仓调用点检索**：用 `git grep -n <pattern> HEAD -- ':!pnpm-lock.yaml' ':!**/CHANGELOG.md' ':!**/generated/**'`（稀疏工作区下磁盘 grep 会漏掉 skip-worktree 隐藏的 `apps/*`）。
- **直接读源码核实真实兼容性**：对受影响的导出定义、底层依赖类型、关键调用点、跨语言契约与文档示例按需打开源码核实，不要仅凭 grep 单行或 manifest 猜测（重点排查类型协变/逆变、硬编码 `peerRange`、同名属性误报与 `@deprecated` 过渡先例）。
- **按查询结果收口交付**：结合源码核实与 `repo-query.mjs` 输出的 `semverPolicy`、`requiredEvidence`、`verification`，给出影响面、兼容性与 semver 结论、同步清单、须执行/已执行的验证命令，以及真实未覆盖缺口（如外部 npm 消费者、未实跑的命令）。
- **根级与浏览器门禁**：`pnpm run check-pack` 须在仓库根执行（勿加 `--filter`）；`browserRuntime=true` 时 `agent-browser` 真实浏览器与 `*.browser.spec.ts` 为必需证据。
