# 验证、运行时冒烟与浏览器资源

测试编写判据见 [`.agents/skills/test-authoring/SKILL.md`](../../.agents/skills/test-authoring/SKILL.md)，生成物清单见 [`generated-artifacts.md`](./generated-artifacts.md)。

## 推送前本地门禁（由 .vite-hooks/pre-push 自动执行）

执行 `git push` 时，`.vite-hooks/pre-push`（`pnpm run check-pre-push`）自动按双基线完成影响面校验，并在命中根共享配置时自动升级全量；常规推送前无需手工全量重跑 [`ci.yml`](../../.github/workflows/ci.yml)：

- **自动前置守卫**：要求工作区干净（无未提交或非忽略未跟踪文件）且为完整检出树（若启用过 [`apps-sparse-checkout`](../../.agents/skills/apps-sparse-checkout/SKILL.md)，须先 `--restore`）。同时在耗时门禁前执行只读基线新鲜度守卫：首次推送新分支时探测远端主干（不可达时自动降级本地基线），落后即 fail-fast 阻断并提示 rebase 命令（绝不自动 rebase；豁免边界见 [`workflow.md`](./workflow.md#git-提交与-hooks)）；已推送分支零联网，仅在本地已知落后时输出只读 `notice` 后放行。
- **双基线自动执行**：具体门禁项、执行顺序与触发条件以 [`scripts/checks/check-pre-push.mjs`](../../scripts/checks/check-pre-push.mjs) 为准（changeset/policy 固定锚定默认主干基线，其余按增量区间路由，触及根共享配置时自动升级全量）。
- **已跟踪面注意**：`test-scripts` 与 `check-context` 依赖 `git ls-files`，新增脚本、测试或文档须提交进入跟踪面后由门禁复核。
- **Linux 沙盒自动降级**：缺少 GTK4 / WebKitGTK 原生开发库（`pkg-config` 探测不满足）时，自动排除 `@greypan/interweave` CGO 项并打印跳过声明，由 CI 兜底。

## 实施期命令与测试层边界

- **聚焦测试**：受影响包用 `pnpm exec turbo test --filter=@greypan/<name>`；单个 spec 用 `pnpm exec vp test run <路径>`（以 `Test Files 1 passed (1)` 核实收窄生效）。**禁止 `pnpm run test -- <路径>`**（参数透传全包，未匹配包会失败）。
- **仓库脚本测试**：`*.test.mjs` 由 `pnpm run test-scripts` 执行，不在 `pnpm run test` 内；未跟踪的新脚本测试在实施期直接用 `node <路径>` 运行。
- **CI 虚拟光标隔离**：无头浏览器虚拟光标默认停在视口左上角，易触发隐藏 overlay 的 phantom hover；不模拟真实指针的 `*.browser.spec.ts` 须隔离 `pointer-events`。
- **网格列数基线**：文档 demo 的网格列数由各自浏览器 spec 钉住，守护 Tailwind v4 自定义变体排序陷阱。
- **测试静默与全量调试**：本地 `vp test` 默认启用 `agent` reporter 与 `silent: 'passed-only'`（完整保留 `error`、`warning` 与 `skipped` 用例统计），CI 自动切回全量 `default` reporter；本地需恢复全量日志时，经 Turbo 传 `MONO_VERBOSE_LOGS=1 pnpm exec turbo test --force --filter=@greypan/<name>`，单文件直跑传 `MONO_VERBOSE_LOGS=1 pnpm exec vp test run <路径>`。

## 前端冒烟门

触及前端运行时的改动，进入创建 PR 与合并前须先在真实运行环境中通过冒烟：

- **Web 与文档 demo**：默认用 `agent-browser`（具体命令以 `agent-browser --help` 为准）。
- **原生应用（如 Interweave）**：在真实应用窗口用 Peekaboo（需 macOS 辅助功能与屏幕录制系统授权，无授权结论无效）或 `computer-use` 验证 OS 集成行为（文件选择、对话框、剪贴板、菜单、Dock）；也可在可独立运行的浏览器预览中用 `agent-browser` 辅助验证前端，两种表面不互替。
- **冒烟覆盖**：改动影响的主路径与失败/取消/空态、桌面与移动视口（无空白/溢出/遮挡/错位）、console 与页面无新增报错。
- **证据档位不混用**：明确标注**仿真无回归**（视口仿真/截图观察，不证明真实触控，且须读回 `window.innerWidth` 确认生效）或**真机验收**（真实设备/应用验收，最高档）。Playwright webkit 不能替代真 Safari 定案；macOS 整片发黑截图视同未取到。构建成功、jsdom 或无障碍树快照不等于真实交互验证。

## 浏览器与本地服务资源回收

任何启动浏览器或本地服务的任务（含非 UI 调研、截图、MCP/CLI 驱动）均遵守：

1. 默认 **headless**；仅需观察窗口或录屏时用 headed 并说明原因。
2. 单任务同时间保持单实例并复用专用 profile；隔离 cookie/storage 用隔离 context，不另起浏览器进程。
3. **严禁触碰用户日常浏览器或默认/命名持久 profile**；只清理本任务创建的临时专用 profile。
4. **只停止本任务启动的进程与 dev server**：关闭 tab 不等于关闭浏览器；退出前核验没有残留进程占用本任务专用 profile，绝不猜测终止共享服务或其他任务的进程（归属无法确认时先按 [`workflow.md`](./workflow.md#授权边界与-pr-自动跟进) 取得授权或记为未完成）。
5. 仅对本地自签名 HTTPS demo 忽略证书错误，不为外部站点放松校验。
