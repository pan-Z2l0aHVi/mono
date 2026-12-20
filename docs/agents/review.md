# PR Review 纪律与自动跟进

本文件定义本仓 PR review 门禁效力、对外输出契约及实施 Agent 的 PR 自动跟进与合并前核对纪律；线上审查器内部 Rubric 由 [`.github/pr-review/prompts/review-direct.md`](../../.github/pr-review/prompts/review-direct.md) 独立自治维护，运维排查与故障码见 [`.github/pr-review/README.md`](../../.github/pr-review/README.md)，权限拆分与安全不变量见 [ADR-0011](../adr/0011-codex-review-gate.md)。授权边界与 PR 自动跟进许可见 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进)。

## 自动审查结论的效力

CI 的 `fast-check` 通过后并行运行 `check` 与 `PR review`，最终由 `PR review gate` 收口，按对外输出契约（`Block` / `Should fix` / `Nit`、`coverage`、`prior_resolutions`、`advisory`、`summary`）产出结论并写回 PR 持久评论。是否列为 required 以仓库 ruleset 为准（`gh api repos/<owner>/<repo>/rulesets`）。

- **结论绑定 head**：`reviewed` 仅覆盖对应 head SHA；head 变更后旧结论过期，`stale`、`unreviewed`、`error`、`not_applicable` 均不代表已审。`reviewed` + `Block > 0`（评论状态 `blocked`）、`error`、`unreviewed` 均判红。
- **结论即 review**：存在可审源码改动、生成物已核对、`coverage.uncovered` 为空、reviewed SHA 等于当前 head、`Block == 0` 且 required `check` 绿时，PR review 完成，无需人工逐行重看。
- **`coverage.uncovered` 补位**：`coverage.inspected` 只记实际读过的路径；`coverage.uncovered` 非空时结论有效且门不变红，但「结论即 review」不成立，列出的未覆盖位置**必须由人工逐项复核**。
- **非阻断 `advisory` 语义**：`advisory`（最多 3 条，覆盖高价值结构异味或超范围提示）以折叠区形式展示，**不计入** `Block / Should fix / Nit` 档位统计，**不阻断**合并与 `0/0/0/0` 自动合并，**不进入** `prior_resolutions`，亦不触发 Agent 自动返工循环。
- **无有效自动结论时**：出现 `error`、`unreviewed`、`stale`、`not_applicable` 或 fork PR 时，须按本文做独立人工审查。

## 审查范围与生成物

- **生成物滤除**：入口滤除与证明边界见 [`generated-artifacts.md`](./generated-artifacts.md#审查范围与编辑拦截的分工)；仅改生成物的 PR 得到 `empty_diff: true`，不算「结论即 review」。
- **增量复审与零增量短路**：复审以前次已审 head 为基线，核查增量与前次发现处置。配置指纹一致、同步 `main` 无合并冲突且滤除生成物后净增量为 0（`zero_incremental_diff`）时，原样继承前次结论（含 `Block` 判定）并依赖 `check` 在新合并树全量复检；基线失效或冲突时重新完整审查。
- **人工复核关注面**：当无有效自动结论或补位 `coverage.uncovered` 时，优先核查公共契约、失败路径、权限/安全、并发/资源、跨包接口、`.changeset/*.md`（见 [`release.md`](./release.md)）及指令/context 改动（见 [ADR-0012](../adr/0012-agent-context-architecture.md)）。

## 发现分档与 PR 自动跟进闭环

- **三档定义**：`Block`（阻断合并：运行失败、回归、契约破坏、安全/权限漏洞、竞态/泄漏、假绿）、`Should fix`（偏离明确需求/规范、边界遗漏、测试或文档失步）、`Nit`（非阻断微调）。每条须带文件行、影响与证据。
- **提 PR 后自动跟进与处置闭环**：
  1. 创建 PR 后自动跟进 CI workflow 与 `PR review gate`，直至读到**绑定当前 `head` SHA 的审查结论正文**：等待 `PR Review Report`（`pr-review-report.yml`，异步 `workflow_run`）写回含 `sha=<current_head_sha>` 的持久评论，或直接下载该 CI run 的 `pr-review-findings` artifact 读取完整发现。`PR review gate` 绿仅代表 `Block == 0`，评论为空或 `sha=` 滞后时说明写回尚未完成，须继续等待或读 artifact。
  2. CI workflow 失败，或审查结果中出现 `Block` / `Should fix` 问题（`Nit` 与 `advisory` 不单独触发重推，仅可随同轮修复顺手处理）时，逐条回到当前代码、测试与规范进行**独立核实与分析**（不盲从也不忽略）：
     - **核实属实**：在当前 PR 分支根因修复、跑通受影响验证与推送前检查后再次常规推送（非 force-push），继续跟进新一轮 workflow 与审查；若修复触及 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进) 中的需逐次授权高风险边界，先暂停请示用户；
     - **误判或无需修改**：在 PR 中补充 comment，写明对应 finding、核实依据（源码/配置/规范路径）与不修改理由；若被判定为误判的属于 `Block` 级发现（导致 required gate 保持红灯），补充 comment 后停止自动循环并上报证据交用户决断。
- **收敛纪律**：
  - **三轮封顶**：人/agent 驱动的语义复审最多三轮，每轮只受理 `Block` 与 `Should fix`；第三轮结束仍有 `Block` 时如实上报证据交用户决断。
  - **复现即重设计**：同一 finding 跨轮第二次出现，回设计层简化或删掉脆弱机制，不叠第三个补丁。
  - **确定性验证先行**：类型、lint、单测与真实复现交给工具闭环；语义审查只审工具测不出的契约与竞态。

## 合并前核对

- **合并前快照核对**：重读 PR 的 `draft`、base/head、该 head 的 PR 触发 workflow run 快照、required `check`、前端冒烟结论（前端改动）、`PR review gate` 及**当前 `head` 的审查结论正文**（确认无未处置的 `Block` / `Should fix` 与未复核的 `coverage.uncovered`；仅 `pr-auto-update-queue` 的 `0/0/0/0` 自动合并路径允许持久评论落后一个 head）。
- **自动合并与严格撤销**：同仓非 `draft`、无 `no-auto-merge` 标签且非 `changeset-release/main` 的 PR 在 `0 Block / 0 Should fix / 0 Nit / 0 uncovered` 且该 head 上所有 PR 触发 workflow 与 required `check` 全绿时，由队列自动开启 `auto-merge` 或原子 squash 合并；若开启后追加提交引入 `Should fix` / `Nit` / `uncovered`，`PR review gate` 会升级为严格门禁判红，并由 `pr-auto-update-queue` 撤销 `auto-merge`（需重跑门禁后方可人工合并）。队列异常重入排查见 [`.github/pr-review/README.md`](../../.github/pr-review/README.md#单仓-pr-自动推进队列pr-auto-update-queue)。
- **受控合并脚本与 `PR review reported` 状态检查**：`pr-review-report.yml` 在评论落盘后向对应 `head_sha` 上报独立 commit status `PR review reported`（纳入 Ruleset 后可彻底消除 `PR review gate` 绿与评论落盘之间的 10–30s 竞态）。Agent 默认**不得裸跑 `gh pr merge`**，经用户授权后的手动合并统一执行 `pnpm run agent:merge-pr <PR>`（即 `scripts/workflow/merge-pr.mjs`）：脚本强制等待匹配当前 `headRefOid` 的 `pr-review-conclusion` 评论落盘，打印全部发现明细；`0/0/0/0` 且未触及 `.github/workflows/**` 时默认交由 `greypan-merge-bot` 自动合并（`BEHIND` 时先 `gh pr update-branch`），仅传 `--manual` 时手动执行；无有效维护者豁免的 `Block > 0` 或非 `reviewed` 状态直接拒合；`Should fix > 0`、`Nit > 0` 与 `uncovered > 0` 默认拒合，必须显式传入 `--ack-should-fix` / `--ack-nit` / `--ack-uncovered`（至少 10 字理由）向 PR 留痕审计评论后才以 `--match-head-commit` 执行 squash 合并。
- **人工合并与安全不变量**：不用 `--admin` 或无条件 `--auto`；涉及审查/队列/Wails 验证 workflow 或 `.github/scripts/` 可信脚本改动时，另核 [ADR-0011](../adr/0011-codex-review-gate.md) 安全不变量。
