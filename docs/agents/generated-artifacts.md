# 生成物清单与审查滤除

判据只有一条：**能否由 generator 完整重建**。入库生成物禁止手写、手改或用格式化/补丁绕过；只能跑对应 generator 产生 diff，并由 `check-generated`（新鲜度）证明，其中 `codeblock/*.ts` 片段另由 `check-codeblocks` 独立编译。

## 入库生成物速查

| 产物                        | 路径                                                                                                  | 触发方式                                                                                                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icons` 图标模块            | [`packages/icons/src/index.ts`](../../packages/icons/src/index.ts)、`packages/icons/src/generated/**` | `pnpm --filter @greypan/icons generate-icons`                                                                                                                                                                           |
| TanStack Router 路由树      | `apps/*/src/routeTree.gen.ts`                                                                         | 对应宿主 dev / build                                                                                                                                                                                                    |
| vue-router 路由类型         | `**/typed-router.d.ts`                                                                                | 对应宿主 dev / build                                                                                                                                                                                                    |
| auto-import 声明            | `**/auto-imports.d.ts`                                                                                | 对应宿主 dev / build                                                                                                                                                                                                    |
| demo 文档 meta 与 codeblock | `apps/*/src/generated/**`                                                                             | 宿主 dev / build（`@greypan/md-to-meta`）；版本 PR 经 [`changeset-version.yml`](../../.github/workflows/changeset-version.yml) 调用 [`changeset-version.sh`](../../apps/interweave/scripts/changeset-version.sh) 重生成 |
| Wails Go bindings           | `apps/interweave/frontend/bindings/**`                                                                | `pnpm exec turbo build --filter=@greypan/interweave-frontend`（单一入口，产出集合守卫防静默少产出，不删旧文件）                                                                                                         |
| Go gRPC bindings            | `apps/*-server/internal/gen/**`                                                                       | `pnpm exec turbo run generate:proto --filter=@greypan/<name>-server` 生成（由对应 `buf.gen.yaml` 驱动；无自动新鲜度校验，改 `proto` 后需人工复跑）                                                                      |

- `apps/*/src/generated/codeblock/**` 不参与 lint/format，逐字节一致契约见 [`packages/md-to-meta/AGENTS.md`](../../packages/md-to-meta/AGENTS.md)。
- 壳文案 `src/locales/*.po` 是**手写译文源**（非生成物，由 `catalog.spec.ts` 校验）；其编译产物已 gitignore（例外：`apps/interweave/frontend/src/locales/ts.loader.js` 为 `loader: 'custom'` 手写受控 custom loader 源码，非编译产物，须入库）。
- `**/__screenshots__/` 与 `**/.vitest-attachments/` 是测试证据，不是生成物，故意不进 `.claude/settings.json` 的 `deny`（以免阻挡合法的视觉基线更新）。

## 审查范围与编辑拦截的分工

[`.claude/settings.json`](../../.claude/settings.json) 的 `permissions.deny` 与 [`.agents/hooks/policy.json`](../../.agents/hooks/policy.json) 共同守护入库生成物编辑拦截（另有 `.env` 读取拦截）；CI 自动审查与人工审查在 `git diff` 入口用 `REVIEW_EXCLUDE_PATHSPECS` 整批滤除入库生成物，两份名单覆盖的入库文件集合由 `pr-review.test.mjs` 双向强校验。被滤除路径不计入 `coverage.inspected` 或 `coverage.uncovered`；生成物正确性由 generator 重建与 `check-generated` 证明，不由审查结论证明（例外：Go gRPC bindings 目前无自动新鲜度校验，见上表）。

| 过滤路径                                                              | 覆盖的清单条目                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `**/generated/**`                                                     | demo 文档 meta/codeblock、`packages/icons/src/generated/**`                                                                                                                                                                                                                           |
| `apps/*/frontend/bindings/**`                                         | Wails Go bindings                                                                                                                                                                                                                                                                     |
| `apps/*-server/internal/gen/**`                                       | Go gRPC bindings                                                                                                                                                                                                                                                                      |
| `**/routeTree.gen.ts`、`**/typed-router.d.ts`、`**/auto-imports.d.ts` | 各宿主的单文件生成声明                                                                                                                                                                                                                                                                |
| `packages/icons/src/index.ts`                                         | icon barrel（审查滤除仅列此文件，`src/generated/**` 已被 `**/generated/**` 覆盖；编辑拦截钩子 `.agents/hooks/policy.json` 与 `.claude/settings.json` 按目录通配 `packages/icons/src/**`；`.gitattributes` 中 `index.ts` 仅标 `linguist-generated=true`、`generated/**` 另加 `-diff`） |

## 新增生成物时

同步更新以下全部位置，缺一处即漂移：本文两张表、对应 `turbo.json` inputs 与产出集合守卫、[`.claude/settings.json`](../../.claude/settings.json) 的 `permissions.deny`、[`.agents/hooks/policy.json`](../../.agents/hooks/policy.json) 的 `generatedArtifacts`、[`.gitattributes`](../../.gitattributes)（巨量 demo 目录另同步根 [`.ignore`](../../.ignore)）、`REVIEW_EXCLUDE_PATHSPECS` 与 `pr-review.test.mjs` 覆盖表，以及 [ADR-0011](../adr/0011-codex-review-gate.md) 相关口径。
