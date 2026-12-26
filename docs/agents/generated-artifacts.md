# 生成物清单与审查滤除

判据：**能否由 generator 完整重建**。入库生成物禁止手改，只通过 generator 产生 diff 并由 `check-generated` 验证新鲜度（`codeblock/*.ts` 另由 `check-codeblocks` 编译）。

## 入库生成物速查

| 产物                        | 路径                                                                                                  | 触发方式                                                                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icons` 图标模块            | [`packages/icons/src/index.ts`](../../packages/icons/src/index.ts)、`packages/icons/src/generated/**` | `pnpm --filter @greypan/icons generate-icons`                                                                                                                                           |
| 路由与自动导入声明          | `apps/*/src/routeTree.gen.ts`、`**/typed-router.d.ts`、`**/auto-imports.d.ts`                         | 对应宿主 dev / build                                                                                                                                                                    |
| demo 文档 meta 与 codeblock | `apps/*/src/generated/**`                                                                             | 宿主 dev / build；版本 PR 经 [`changeset-version.yml`](../../.github/workflows/changeset-version.yml) 调用 [`changeset-version.sh`](../../apps/interweave/scripts/changeset-version.sh) |
| Wails Go bindings           | `apps/interweave/frontend/bindings/**`                                                                | `pnpm exec turbo build --filter=@greypan/interweave-frontend`（不删旧文件）                                                                                                             |
| Go gRPC bindings            | `apps/*-server/internal/gen/**`                                                                       | `pnpm exec turbo run generate:proto --filter=@greypan/<name>-server`（无自动新鲜度校验，改 `proto` 后人工复跑）                                                                         |

- `apps/*/src/generated/codeblock/**` 不参与 lint/format（逐字节一致契约见 [`packages/md-to-meta/AGENTS.md`](../../packages/md-to-meta/AGENTS.md)）。
- `src/locales/*.po` 与 `apps/interweave/frontend/src/locales/ts.loader.js` 是手写源码（非生成物）；`**/__screenshots__/` 与 `**/.vitest-attachments/` 是测试证据，不进编辑拦截。

## 审查范围与编辑拦截的分工

[`.claude/settings.json`](../../.claude/settings.json) `permissions.deny` 与 [`.agents/hooks/policy.json`](../../.agents/hooks/policy.json) 拦截入库生成物编辑；CI/人工审查在 `git diff` 入口用 `REVIEW_EXCLUDE_PATHSPECS` 滤除，两份名单由 `pr-review.test.mjs` 双向强校验。被滤除路径不计入 `coverage.inspected`/`uncovered`。

| 过滤路径                                                              | 覆盖条目                                                    |
| --------------------------------------------------------------------- | ----------------------------------------------------------- |
| `**/generated/**`                                                     | demo 文档 meta/codeblock、`packages/icons/src/generated/**` |
| `apps/*/frontend/bindings/**`                                         | Wails Go bindings                                           |
| `apps/*-server/internal/gen/**`                                       | Go gRPC bindings                                            |
| `**/routeTree.gen.ts`、`**/typed-router.d.ts`、`**/auto-imports.d.ts` | 各宿主单文件生成声明                                        |
| `packages/icons/src/index.ts`                                         | icon barrel                                                 |

## 新增生成物时

同步更新：本文件、`turbo.json` inputs 与产出守卫、[`.claude/settings.json`](../../.claude/settings.json)、[`.agents/hooks/policy.json`](../../.agents/hooks/policy.json)、[`.gitattributes`](../../.gitattributes)（大目录另同步根 [`.ignore`](../../.ignore)）、`REVIEW_EXCLUDE_PATHSPECS`、`pr-review.test.mjs` 覆盖表及 [ADR-0011](../adr/0011-codex-review-gate.md)。
