# ADR-0011: Codex 自动 PR 审查门与安全不变量

- **Date**: 2026-11-04
- **Status**: 已接受

## 背景

人工独立 review 存在等待瓶颈且难以避免同份 diff 的低级遗漏。仓库在 PR CI 中引入 Codex 自动审查门，核心难点在于：PR 验证 workflow 处于只读权限面、待审代码与被审工作区同处一处、模型输出具有概率性，以及并发合入场景下的重复重跑雪崩风险。

## 决策

### 1. 唯一默认结论与 fail-closed 门禁模型

- `Codex review gate` 为 `main` 分支保护的 required check，承担本仓默认 PR review 结论（红绿映射与三档处置以 `docs/agents/review.md` 为准）。
- **独立性与结果分离**：独立性来自「模型在只读隔离 runner 上只读 PR diff 与仓库判据、脱离实施者叙述」且结论绑定当前 head；绿色 CI `check` 不代表 review 完成，审查结论亦不替代 `check`。
- **故障态显式区分**：配置/调用故障（`error`）与产出不可用/缺覆盖清单（`unreviewed`）严禁伪装成 `Block 0` 的绿色通过态，确保门坏了会变红拦截而不是静默放行。

### 2. 权限拆分与可信基线隔离

- **只读/写回拆分**：模型仅在 PR 验证的只读 job（sandbox `read-only`）内运行；PR 持久评论写回与自动重试由 `workflow_run` 触发的独立写回 workflow `Codex Review Report` 完成（不调用模型，且严格校验同源仓库、非版本分支、非取消 run）。
- **可信输入取自 PR base**：prompt、schema、判定脚本、生成物排除清单、影响面查询与自撰审校 skill 一律从 PR base 提取至临时目录执行，禁止读取 PR head 工作区的 `.agents/skills/`，防止 PR 作者通过自改脚本或排除清单绕过审查。
- **密钥与运行环境**：API 密钥仅注入预检与模型调用步骤，不下放 job 级且不设默认值；模型 job 固定运行在 `ubuntu-24.04`（规避 `ubuntu-26.04` 下 `sudo-rs` / `uutils` 导致 `drop-sudo` socket ACL 校验失败的上游问题）。

### 3. 审查范围、幂等复用与自动恢复

- **入库生成物滤除**：依据 `docs/agents/generated-artifacts.md` 口径在 `git diff` 入口滤除可由 generator 完整重建的产物，使其不计入 `coverage`，排除清单变更纳入配置指纹。
- **高风险预注入**：脚本按风险分级组装 `review-preload.md` 并在 prompt 内嵌核心判据，避免模型开局整篇读取长文档消耗上下文并诱发提前收口。
- **自动恢复上限**：仅当 `status=unreviewed`（`missing_coverage` / `unusable_output`）且 CI run 与写回 run 均处于首轮 attempt 时触发一次 `gh run rerun --failed`，防止循环烧模型。

### 零增量短路与单头 PR 自动推进队列

- **幂等与 `zero_incremental_diff` 复用**：同一 head 且配置指纹（模型、端点、基线契约模板与 schema SHA-256 哈希，缺失即 fail-closed 拒绝复用）一致时走 `same_head` 复用；经 `Update branch` 同步 `main` 前移且无冲突、滤除生成物后净增量为零时走 `zero_incremental_diff` 原样继承旧结论，避免无意义重跑。
- **单头 FIFO 自动推进队列**：在严格要求跟上 `main` 且并发合入多个 PR 时，由单头 FIFO 队列串行调用 `update-branch` 触发后续 CI 与原生 auto-merge，防止多 PR 同时基于旧 `main` 反复重跑造成 CI 与模型资源雪崩。

## 后果

- 审查结论机械绑定当前 head 与可信基线，消除默认人工初审等待成本同时守住只读/写回安全边界。
- 门未覆盖到的高风险区域通过 `coverage.uncovered` 显式暴露，由人工按需复核兜底。
