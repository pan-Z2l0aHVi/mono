# PR 审查运行手册

本文只做导航：结论怎么读、出故障时按什么顺序查、到哪里找当前事实。门禁效力、输出契约与实施 Agent PR 跟进纪律见 [`review.md`](../../docs/agents/review.md)，线上审查器独立 Rubric 见 [`.github/pr-review/prompts/review-direct.md`](./prompts/review-direct.md)，机制与安全不变量以 [ADR-0011](../../docs/adr/0011-codex-review-gate.md) 与脚本为准；本文不维护状态全集、错误码表、重试次数、并发数与计数字段。

## 结论怎么读

结论评论头部有被审 head 的 `sha`，结论只对那个 head 有效。红绿判据与三条判定见
[`review.md`](../../docs/agents/review.md#自动审查结论的效力)，本文不复述映射。

三类阅读语义，不是状态枚举：

- **有结论**：按 `review.md` 的三档处置；`coverage.uncovered` 非空时由人工逐项补位；折叠区中的 `advisory` 仅为非阻断参考建议，不计入 `Block / Should fix / Nit`，不影响自动合并。
- **结论失效**：head 变了、没有可审结论、来自 fork 或 `empty_diff` 时，按 `review.md` 做完整独立审查。
- **运行失败**（`error`）：按下面顺序找原因。

## 故障码与重跑

故障码与 `状态轨迹` 的当前枚举以脚本常量为准，用稳定 grep 查，不在本文抄表；结论 marker 的 `status` 语义由
[`review.md`](../../docs/agents/review.md#自动审查结论的效力) 定义，本文不重复。

```bash
grep -n "AUTO_RETRY_ERROR_CODES\|coverage\|attempt" .github/scripts/pr-review.mjs
```

某类故障是否重跑、重跑几次、`状态轨迹` 保留几条，同样读该常量与判定逻辑；人工不要凭记忆加次数。

## 排查顺序

1. 先看 CI run 的 job 日志，定位失败 step 与原始错误。
2. 再看 `pr-review-findings` 产物是否存在，`review-scope.json` 与结论 JSON 能否解析。
3. 核对 `coverage` 是否满足 schema 与命中要求，以及 `attempt` 是否已用尽恢复额度。
4. 最后看写回 job：评论 API 权限、产物下载 token 与评论是否已存在。

## 复用路径（同 head 与零增量）

- `same_head`：同一 head 且配置指纹一致、旧结论为 `reviewed` 且带完整 `coverage` 时直接复用。
- `zero_incremental_diff`：同步 `main` 后三方合并无冲突且滤除生成物后净增量为 0 时，原样继承前次结论（含 `Block` 判定）并在评论中区分标注，不重复调用模型；安全性依赖 Merge 平面 `check` 在新合并树上全量重跑。
- 配置指纹同时绑定运行引擎、可信基目录下的 `review-direct.md` / `review-findings.schema.json` / `review-turn1.schema.json` 以及可选 `PR_REVIEW_EXTRA_HEADERS` 模板哈希，任一契约文件缺失则 fail-closed 拒绝复用；Spec 载荷不纳入配置指纹，也不击穿 `same_head` / `zero_incremental_diff` 复用。语义边界与设计取舍见 [`review.md`](../../docs/agents/review.md#审查范围与生成物) 与 [ADR-0011](../../docs/adr/0011-codex-review-gate.md)。

## 单仓 PR 自动推进队列（pr-auto-update-queue）

- 作用：在 `CI` 完成后按共享纯函数 `.github/scripts/lib/auto-merge-eligibility.mjs` 对满足 `0 Block / 0 Should fix / 0 Nit / 0 uncovered` 的同仓 PR 自动开启原生 `auto-merge`（或在已 `CLEAN`/`HAS_HOOKS` 时以 `sha` 锁定原子 squash 合并），不达标时自动撤销；并在下游以单头 FIFO 队列串行调用 `update-branch` 同步 `main`。详见 [ADR-0011](../../docs/adr/0011-codex-review-gate.md#零增量短路与单头-pr-自动推进队列)。
- 仓库配置要求：
  1. 在仓库 Settings 开启 **Allow auto-merge**。
  2. 创建一个仅安装到本仓库的 GitHub App，最小权限设为 **Contents: Read and write** 与 **Pull requests: Read and write**。
  3. 在仓库 Secrets 配置 `PR_QUEUE_APP_ID`（App ID / Client ID）与 `PR_QUEUE_APP_PRIVATE_KEY`（私钥 PEM）。未配置时工作流会优雅跳过并在 Step Summary 输出提示（exit 0）。
- 安全围栏与状态机：全仓零 `pull_request_target`；双 token 分离（`GITHUB_TOKEN` 只读查最新 `CI` run 与下载 artifact，单仓 App token 仅写 PR）与双 job 并发隔离（`reconcile-auto-merge` 按分支隔离，`advance-queue` 全局单头串行锁）。仅纳入 `open`、base 为 `main`、非 `draft`、无 `no-auto-merge` 标签、非 `changeset-release/main` 且同仓的 PR；事前刹车用 Draft 或 `no-auto-merge` 标签，已开启后即时刹车转回 Draft 或点击 `Disable auto-merge`；遇 App 缺 `workflows` 权限（`403/422`）安全跳过不阻塞队列；冗余 `workflow_run` 收敛上，`reconcile-auto-merge` 仅对 `ci.yml` 跳过 `cancelled`/`skipped`（保留重型验证 `cancelled` 报错），`advance-queue` 跳过 `ci.yml` `skipped` 与 `merged_clean_pr`（保留 `ci.yml` `cancelled` 防止队列饥饿）。队列 `reconcile` 因失败中断时，可通过 `gh run rerun <run-id> --failed` 重入（`workflow_dispatch` 仅推进 `advance-queue`，不执行 `reconcile`）。实现见 [`.github/scripts/pr-auto-update-queue.mjs`](../scripts/pr-auto-update-queue.mjs) 与 [`.github/workflows/pr-auto-update-queue.yml`](../workflows/pr-auto-update-queue.yml)。

## 文件级指针

- 判据、状态、恢复：`grep -n "AUTO_RETRY_ERROR_CODES\|coverage\|attempt" .github/scripts/pr-review.mjs`
- 并发：`grep -n "concurrency" .github/workflows/pr-review-report.yml`
- 写回：`.github/workflows/pr-review-report.yml`
- 自动合并触发白名单与收敛原因常量：`.github/scripts/lib/workflow-topology.mjs`（`AUTO_MERGE_TRIGGER_WORKFLOW_PATHS`）与 `.github/scripts/pr-auto-update-queue.mjs`

## 维护约定

改动相关文件时，必须同时核对下面两条，它们与脚本和测试一起构成同步断言：

1. `pr-review` 使用无 shell 直调 API 引擎并在 `ubuntu-latest` 运行，全仓不再调用 `openai/codex-action` 或固定 `ubuntu-24.04`。
2. `.github/pr-review/prompts/review-direct.md` 为独立自治的线上审查 Rubric 模块，不再要求与 `docs/agents/review.md` 手工双边同步，但必须严格遵守对外输出契约（`Block` / `Should fix` / `Nit`、`advisory`、`coverage`、`prior_resolutions`、`summary`）。

本手册只做导航，不新增门禁。
