# 验证、运行时冒烟与浏览器资源

写/改复杂异步、UI 或契约测试前即时加载 [`.agents/skills/test-authoring/SKILL.md`](../../.agents/skills/test-authoring/SKILL.md)；生成物清单见 [`generated-artifacts.md`](./generated-artifacts.md)。

## 推送前本地门禁（由 .vite-hooks/pre-push 自动执行）

`git push` 自动运行 `.vite-hooks/pre-push`（`pnpm run check-pre-push`，实现见 [`scripts/checks/check-pre-push.mjs`](../../scripts/checks/check-pre-push.mjs)），常规推送前无需手工全量重跑 [`ci.yml`](../../.github/workflows/ci.yml)：

- **前置守卫**：要求工作区干净且为完整检出树（稀疏恢复见 [`environment.md`](./environment.md#新-worktree-准备与稀疏隔离)），并校验基线新鲜度（变基与豁免见 [`workflow.md`](./workflow.md#git-提交与-hooks)）。
- **已跟踪面与沙盒降级**：`test-scripts` 与 `check-context` 读 `git ls-files`，新增文件须先提交；Linux 缺 GTK4/WebKitGTK 时自动跳过 `@greypan/interweave` CGO 项由 CI 兜底。

## 实施期命令与测试层边界

- **聚焦测试**：受影响包用 `pnpm exec turbo test --filter=@greypan/<name>`；单 spec 用 `pnpm exec vp test run <路径>`（以 `Test Files 1 passed (1)` 核实生效）。**禁止 `pnpm run test -- <路径>`**（参数透传全包会失败）。
- **脚本测试**：`*.test.mjs` 由 `pnpm run test-scripts` 执行（不在 `pnpm run test` 内）；未跟踪新脚本测试直接用 `node <路径>`。
- **浏览器测试陷阱**：无头浏览器默认光标停在左上角易触发 phantom hover，不模拟指针的 `*.browser.spec.ts` 须隔离 `pointer-events`；本地与 CI 下 `vp test` 均默认紧凑静默通过用例，需全量日志按 [`build.md`](./build.md#命令与上游依赖) 传 `MONO_VERBOSE_LOGS=1`。

## 前端冒烟门

触及前端运行时的改动，提 PR 与合并前须在真实运行环境冒烟（Web/demo 用 `agent-browser`；Interweave 原生集成用 Peekaboo 或 `computer-use`，两种表面不互替）：

- 覆盖主路径、失败/取消/空态、桌面与移动视口（无空白/溢出/遮挡/错位）及零新增 console/page 报错。
- 明确标注**仿真无回归**（须读回 `window.innerWidth` 确认生效）或**真机验收**；Playwright webkit 不替代真 Safari；构建成功、jsdom 或无障碍树快照不等于真实交互验证。

## 浏览器与本地服务资源回收

1. 默认 **headless**，单任务保持单实例复用专用 profile，隔离存储用隔离 context。
2. **严禁触碰用户日常浏览器或默认/持久 profile**；仅清理本任务创建的临时 profile。
3. **只停止本任务启动的进程与 dev server**（关闭 tab ≠ 关闭浏览器），归属不明时先按 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进) 确认或记为未完成。
4. 仅对本地自签名 HTTPS demo 忽略证书错误。
