# PR Review 纪律与自动跟进

线上审查 Rubric 见 [`.github/pr-review/prompts/review-direct.md`](../../.github/pr-review/prompts/review-direct.md)，运维与故障码见 [`.github/pr-review/README.md`](../../.github/pr-review/README.md)，权限与安全不变量见 [ADR-0011](../adr/0011-codex-review-gate.md)，授权边界见 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进)。

## 自动审查结论的效力

CI 并行运行 required `check` 与 `PR review`（后接 `PR review gate`），按 `Block` / `Should fix` / `Nit`、`coverage`、`prior_resolutions`、`advisory` 写回持久评论。

- **结论绑定 head**：`reviewed` 仅对对应 head SHA 有效；`stale` / `unreviewed` / `error` / `not_applicable` 或 `Block > 0` 均无效或判红。
- **结论即 review**：存在可审源码改动、生成物已核对、`coverage.uncovered` 为空、reviewed SHA 等于当前 head、`Block == 0` 且 required `check` 绿时无需逐行重看。
- **`coverage.uncovered`**：非空时门不变红，但「结论即 review」不成立，未覆盖位置**必须由人工逐项复核**。
- **非阻断 `advisory` 语义**：最多 3 条折叠展示，不计入档位统计、不阻断合并/自动合并、不进 `prior_resolutions`、不触发自动返工。
- **无有效自动结论时**（`error`/`unreviewed`/`stale`/`not_applicable`/fork PR）：执行独立人工审查。

## 审查范围与生成物

- **生成物滤除**：见 [`generated-artifacts.md`](./generated-artifacts.md#审查范围与编辑拦截的分工)；仅改生成物的 PR 返回 `empty_diff: true`，不算「结论即 review」。
- **零增量短路**：配置指纹一致、无合并冲突且滤除生成物后净增量为 0（`zero_incremental_diff`）时原样继承前次结论，由 `check` 在新合并树复检；基线失效或冲突时全量重审。
- **人工复核重点**：公共契约、失败路径、权限/安全、并发/资源、跨包接口、`.changeset/*.md`（[`release.md`](./release.md)）及指令/context 改动（[ADR-0012](../adr/0012-agent-context-architecture.md)）。

## 发现分档与 PR 自动跟进闭环

- **三档**：`Block`（运行失败、回归、契约破坏、安全漏洞、竞态/泄漏、假绿）、`Should fix`（偏离需求/规范、边界遗漏、测试/文档失步）、`Nit`（非阻断微调）。
- **自动跟进闭环**：
  1. 提 PR 后持续跟进 CI 与 `PR review gate`，直至读到绑定当前 `head` SHA 的结论正文（等待 `PR Review Report` 写回含 `sha=<head>` 的评论，或下载 `pr-review-findings` artifact；`PR review gate` 绿仅代表 `Block == 0`）。
  2. CI 失败或出现 `Block` / `Should fix`（`Nit` 与 `advisory` 不单独触发重推）时逐条独立核实：
     - **属实**：根因修复、过受影响验证与推送前检查后常规推送继续跟进；触及[`workflow.md`](./workflow.md#授权边界与-pr-自动跟进)高风险边界时先请示用户。
     - **误判或无需修改**：在 PR 发普通 comment 写明 finding、源码/规范依据与理由；若仍存在 `Block` / `Should fix` / `uncovered`，停止自动循环并上报用户决断（Agent **严禁**代发 `/pr-review-override` 或 `/pr-review-ack`）。
- **收敛纪律**：语义复审**三轮封顶**；同一 finding 跨轮第二次出现回设计层简化或删除脆弱机制；确定性检查交给工具，语义审查只审工具测不出的契约与竞态。

## 合并前核对

- **快照核对**：确认 `draft`、base/head、全部 PR workflow、required `check`、前端冒烟（前端改动）、`PR review gate` 及当前 `head` 审查正文（无未处置 `Block` / `Should fix` / `uncovered`）。
- **自动合并与撤销**：同仓非 `draft`、无 `no-auto-merge` 标签且非 `changeset-release/main` 的 PR 在 `0/0/0/0` 且所有检查全绿时自动合并；追加提交引入问题时 `PR review gate` 判红并撤销 `auto-merge`。
- **双状态检查与 4 档放行**（细节见 [ADR-0011](../adr/0011-codex-review-gate.md)）：`PR review reported` 保证评论落盘；`PR review clearance` + `PR review gate` 实施 4 档门禁：
  - `Block > 0`：判红，须用户 `/pr-review-override <head_sha> <理由≥10字>` 并重跑；
  - `Should fix > 0` 或 `uncovered > 0`：`PR review clearance = failure` 硬拦合并，须用户 `/pr-review-ack <head_sha> <理由≥10字>` 翻绿（全量重跑 CI 后需重发）；
  - `Nit > 0`（无上两项）：禁自动合并，可直接手动合并；
  - `0/0/0/0`：全绿，允许自动合并。
- **人工合并**：禁用 `--admin` 或无条件 `--auto`；改审查/队列/Wails workflow 或 `.github/scripts/` 须核 [ADR-0011](../adr/0011-codex-review-gate.md) 安全不变量。
