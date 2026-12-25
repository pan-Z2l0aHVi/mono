# ADR-0011: Codex 自动 PR 审查门与安全不变量

- **Date**: 2026-11-04
- **Status**: 已接受

## 背景

人工独立 review 存在等待瓶颈且难以避免同份 diff 的低级遗漏。仓库在 PR CI 中引入 Codex 自动审查门，核心难点在于：PR 验证 workflow 处于只读权限面、待审代码与被审工作区同处一处、模型输出具有概率性，以及并发合入场景下的重复重跑雪崩风险。

## 决策

### 1. 唯一默认结论与 fail-closed 门禁模型

- `PR review gate`（历史名 `Codex review gate`）为 `main` 分支保护的 required check，承担本仓默认 PR review 结论（红绿映射与三档处置以 `docs/agents/review.md` 为准）。
- **独立性与结果分离**：独立性来自「模型在只读隔离 runner 上只读 PR diff 与仓库判据、脱离实施者叙述」且结论绑定当前 head；绿色 CI `check` 不代表 review 完成，审查结论亦不替代 `check`。
- **故障态显式区分**：配置/调用故障（`error`）与产出不可用/缺覆盖清单（`unreviewed`）严禁伪装成 `Block 0` 的绿色通过态，确保门坏了会变红拦截而不是静默放行。

### 2. 权限拆分与可信基线隔离

- **只读/写回拆分**：模型仅在 PR 验证的只读 job（sandbox `read-only`）内运行；PR 持久评论写回与自动重试由 `workflow_run` 触发的独立写回 workflow `PR Review Report` 完成（不调用模型，且严格校验同源仓库、非版本分支、非取消 run；版本分支仅由独立 `report-not-applicable` job 校验发版 PR 作者后上报豁免双 status `PR review reported` 与 `PR review clearance`）。
- **可信输入取自 PR base**：prompt、schema、判定脚本、生成物排除清单、影响面查询与自撰审校 skill 一律从 PR base 提取至临时目录执行，禁止读取 PR head 工作区的 `.agents/skills/`，防止 PR 作者通过自改脚本或排除清单绕过审查。
- **密钥与运行环境**：API 密钥仅注入预检与模型调用步骤，不下放 job 级且不设默认值；模型 job 固定运行在 `ubuntu-24.04`（规避 `ubuntu-26.04` 下 `sudo-rs` / `uutils` 导致 `drop-sudo` socket ACL 校验失败的上游问题）。

### 3. 审查范围、幂等复用与自动恢复

- **入库生成物滤除**：依据 `docs/agents/generated-artifacts.md` 口径在 `git diff` 入口滤除可由 generator 完整重建的产物，使其不计入 `coverage`，排除清单变更纳入配置指纹。
- **高风险预注入**：脚本按风险分级组装 `review-preload.md` 并在 prompt 内嵌核心判据，避免模型开局整篇读取长文档消耗上下文并诱发提前收口。
- **自动恢复上限**：仅当 `status=unreviewed`（`missing_coverage` / `unusable_output`）且 CI run 与写回 run 均处于首轮 attempt 时触发一次 `gh run rerun --failed`，防止循环烧模型。

### 零增量短路与单头 PR 自动推进队列

- **幂等与 `zero_incremental_diff` 复用**：同一 head 且配置指纹（模型、端点、基线契约模板与 schema SHA-256 哈希，缺失即 fail-closed 拒绝复用）一致时走 `same_head` 复用；经 `Update branch` 同步 `main` 前移且无冲突、滤除生成物后净增量为零时走 `zero_incremental_diff` 原样继承旧结论，避免无意义重跑。
- **0/0/0/0 全自动合并与单头 FIFO 串行推进队列**：全仓零 `pull_request_target`，由单一高权 workflow `pr-auto-update-queue.yml` 采用双 token 分离（`GITHUB_TOKEN` 仅只读查询最新 `CI` run 与下载审查产物；单仓 App token 仅做 PR 写操作）与双 job 并发隔离（`reconcile-auto-merge` 按分支隔离防事件驱逐；`advance-queue` 保留全局单头 FIFO 串行锁）：
  - 对同仓、非 `draft`、无 `no-auto-merge` 标签、非 `changeset-release/main` 的 PR，当最新 `CI` 全绿且审查满足 `0 Block / 0 Should fix / 0 Nit / 0 uncovered` 时自动开启原生 `auto-merge`（`SQUASH`），已在 `CLEAN`/`HAS_HOOKS` 时以 `sha` 锁定直接 squash 合并（遇 `405/409` 回退开启 `auto-merge`，遇 App 缺 `workflows` 权限 `403/422` 跳过不阻塞队列）。
  - **双层 fail-closed 防抢跑**：`pr-review-gate` 检测到 `auto_merge != null` 时动态升级为严格 `0/0/0/0` 门禁阻断抢跑误合；特权侧在结论退化或 CI 失败时主动撤销 `auto-merge`。
  - **触发源与判据分离**：`workflow_run` 事件只提供 `head_sha` 与触发时机；遇平台 `UNSTABLE` 拒绝时，判据中的 run 集合由只读 `GITHUB_TOKEN` 按 `head_sha` 独立快照取得。未完成的 run 只能导致 `noop(checks_pending)` 等待后续完成事件，未通过或快照截断/无法归因只能导致显式失败（`::error::` + 非零退出），二者均不得放行。
  - **触发源白名单唯一权威**：允许触发 `reconcile-auto-merge` 的 PR workflow 全集唯一定义于 `.github/scripts/lib/workflow-topology.mjs` 的 `AUTO_MERGE_TRIGGER_WORKFLOW_PATHS`（以仓库内 path 而非 display name 校验，防 PR 分支同名 workflow 冒充），由拓扑并集断言覆盖全仓非 `closed`-only 的 `pull_request` workflow；`reconcile-auto-merge` 仅对 `ci.yml` 过滤 `cancelled`/`skipped`（保留重型验证 `cancelled` 报错）；`advance-queue` 响应 `push`、`workflow_dispatch`、非 `skipped` 的 `ci.yml`（保留 `ci.yml` `cancelled` 防队头 PR 取消导致队列饥饿）以及刚新开启 `auto-merge`（`reconcile_action == 'enabled_auto_merge'`）时的即时推进，并在 `reconcile_action == 'merged_clean_pr'` 时跳过（由 App token 原子 squash 触发的 `push: main` 推进队列），`wails-verify.yml` 与 `pr-auto-update-queue.yml` 均纳入 `docs/agents/review.md` 复核清单。

## 后果

- 审查结论机械绑定当前 head 与可信基线，消除默认人工初审等待成本同时守住只读/写回安全边界。
- 门未覆盖到的高风险区域通过 `coverage.uncovered` 显式暴露，由人工按需复核兜底。

## 演进注记（2026-12）

- **无 shell 两段式直调引擎与 `pr-review` 全量切换**：线上审查已由旧 CLI action（`ubuntu-24.04` + `review-preload.md`）演进为 Node 无 shell 直调 Responses API 引擎（`ubuntu-latest` + `.github/pr-review/prompts/review-direct.md` 独立自治 Rubric），全链路路径、环境变量、Job/Check 名（`PR review` / `PR review gate`）、Artifact 名（`pr-review-findings` / `pr-review-gate-decision-attempt-*`）及豁免指令（`/pr-review-override`）已统一收口至 `pr-review` / `PR_REVIEW_*`（仅保留历史评论 marker `<!-- codex-review-conclusion` 兼容识别）。
- **双信任域 Spec 隔离**：`commandRun` 按需采集同仓关联 Issue（仅 `issues: read` 只读权限，限定 `OWNER`/`MEMBER`/`COLLABORATOR` 才注入正文，拒绝跨仓引用、HTML 注释与代码块）与 PR base 白名单 ADR（`docs/adr/00xx-*.md`）；作者可控文本包裹于 `<untrusted-pr-spec>`（数据而非指令），可信基线 ADR 独立置于可信基线小节；Spec 不参与 `config_fingerprint` 亦不击穿 `same_head`/`zero_incremental_diff` 复用。
- **非阻断 `advisory` 通道**：Schema 新增紧凑 4 字段、上限 3 条的非阻断 `advisory`（Standards 结构异味与 Spec 超范围提示），宽松降级解析且不计入 `0/0/0/0` 自动合并与 `prior_resolutions`。
- **服务端双状态检查（`PR review reported` + `PR review clearance`）与 `/pr-review-ack`**：`pr-review-report.yml` 升级为单写者双触发源（`workflow_run` + `issue_comment: [created, edited, deleted]`），由无锁 `resolve-target` 前置完成维护者身份鉴权，隔离 `actions: write` 至 `workflow_run`-only 的 `auto-retry-empty-review` job（仅在首轮 attempt 的失败 CI 上触发，`attempt >= 2` 的 `exhausted` 状态由 `reconcile-report` 纯函数补算），在按 PR 串行的 `reconcile-report-and-status` job 中以 fail-closed 顺序落盘结论评论并上报 `PR review reported`（评论落盘健康度）与 `PR review clearance`（`Should fix`/`uncovered` 需 `/pr-review-ack <head_sha> <理由≥10字>`，仅采信 `createdAt > meta.generated_at` 并支持删除/改写撤回；`Nit` 直接放行手动合并）；`report-not-applicable` 增加发版分支作者校验后上报豁免双 `success`。客户端包装脚本 `agent:merge-pr` 同步下线。
- **全并行单段 CI 与全仓静态门禁加固**：`ci.yml` 将 `fast-check` 与 `check` 合并为单段 `check` 与 `PR review` 并行、`pr-review-gate` 解除对 `check` 串行依赖并收窄 `PR_REVIEW_NOT_APPLICABLE` 仅认同仓发版分支；`workflow-topology` 新增全仓 SHA pinning、job `timeout-minutes`、防 `run:` 表达式注入、`persist-credentials: false`、`sparse-checkout` 目录及 Node 20 LTS 兼容 6 项静态门禁。
