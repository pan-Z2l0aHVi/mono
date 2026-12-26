# ADR-0012: 精简 Agent Context 体系、跨端适配与 skill 自包含边界

- **Date**: 2026-11-27
- **Status**: 已接受

## 背景

前沿编码模型已内化通用工程常识，过多的防御性规则、无作用域过滤的常驻 rules、碎片化的指南以及可从代码/配置直接推导的环境缓存会稀释模型注意力并引发指令冲突与维护漂移。

## 决策

### 1. 四条二元删留判据与唯一权威

全仓 Agent 指令语料不设纯字符数配额，按以下四条二元判据维护，且每个主题只设一个权威来源：

1. **删 No-op**：前沿模型已内化的通用工程能力（如通用测试结构、不吞异常等）直接删除。
2. **确定性优先 + 跨端红线兜底**：可机械拦截的约束优先交给 CI、lint、git hooks 与 `.claude/settings.json`；因 Codex CLI 采用无沙箱模式且不读 `.claude/settings.json`，跨客户端高危红线（入库生成物、敏感/工具链配置禁改、共享 worktree 破坏性 Git 操作）在根 [`AGENTS.md`](../../AGENTS.md) 保留极简兜底。
3. **删环境缓存**：源码、`package.json`、构建配置、workflow 与 `--help` 可直接读出的事实不再重复抄入文档。
4. **先锁 Must-Keep 不变量**：只保留无法从代码推导的仓库特有边界、跨包隐式耦合、非显然时序/工具链坑与产品边界。

### 2. 分层结构、跨 Harness 适配与门禁

- **分层入口**：根 [`AGENTS.md`](../../AGENTS.md) 承载项目身份、红线边界、正向本地自治许可与任务路由（不设 `CONTEXT.md` 夹层）；[`ARCHITECTURE.md`](../../ARCHITECTURE.md) 承载紧凑 workspace 地图；`docs/agents/` 按任务场景分支隔离；包/应用级 `AGENTS.md` 按真实信息增量按需建档（取消全包空壳强制门禁，已建档入口继续受检）。
- **跨 Harness 适配边界**：仓库根目录禁止出现 `CLAUDE.md`（一旦存在会静默关闭 Claude Code 的包级 `AGENTS.md` 按需注入）；`.claude/rules` 与 `.claude/skills` 统一以 POSIX 相对软链指向 `.agents/` 单份实体目录；`.agents/rules/` 必须带 `paths:` 作用域 frontmatter 并在根 `AGENTS.md` 显式链接路由，避免无条件常驻泄漏。
- **`check-context` 机器门禁**：校验全仓已跟踪 Markdown 的断链、本地锚点、非根文档 `./`/`../` 相对路径规范、指令面入站链接、授权指针、非权威标记、根 `pnpm run <cmd>` 存在性及上述跨端适配边界。

### 3. 自撰 skill 运行时自包含与按需触发纪律

- **运行时零 workspace 依赖**：仓库自撰 skill（如 `skills/*/*.mjs`）不导入 `@greypan/monorepo-kit` 等需先 `vp pack` 构建的内部包，使 skill 的可用性与版本演进彻底解耦于包构建和发版周期（接受少量纯函数重复作为隔离代价）。
- **严控开局预加载与第三方自动发现**：消融实验表明，开局探索期过早加载宽泛 skill 会显著膨胀上下文并稀释注意力，而按需/即时加载（如写测试前即时加载 `test-authoring`、仅改动既有公开包契约时加载 `monorepo-change-impact`）具备更高信噪比。第三方 vendored skill 默认不向 coding agent 自动触发（仅保留显式 `disable-model-invocation: true` 或 CI 专用的高信噪比审校技能）。

## 后果

- 常驻上下文负载与指令碎片显著下降，模型注意力集中于真实不变量。
- 跨客户端适配与文档漂移由 `check-context` 与 `no-mutual-links` 门禁机械兜底，其余规则细节以四条判据和检查实现为准。
