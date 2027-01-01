/**
 * 归一化布尔型环境变量：空串、`0`、`false` 均视作关闭。
 * 与 `docs/agents/build.md` 及根 `vite.config.ts` 保持同一口径，禁止用裸 `Boolean(process.env.CI)`。
 */
function isEnvFlagEnabled(value: string | undefined): boolean {
  return !['', '0', 'false'].includes(value ?? '')
}

/**
 * 构建期环境变量归一化：`isCI` 控制生产/发布行为，`isVerbose`（`CI || MONO_VERBOSE_LOGS`）控制构建资产日志；
 * 测试期日志详细度独立于 `CI`，仅由 `MONO_VERBOSE_LOGS` 控制（见 `baseTestConfig`）。
 */
export interface BuildEnv {
  readonly isCI: boolean
  readonly isVerbose: boolean
}

export function resolveBuildEnv(env: Record<string, string | undefined> = process.env): BuildEnv {
  const isCI = isEnvFlagEnabled(env.CI)
  const isVerbose = isCI || isEnvFlagEnabled(env.MONO_VERBOSE_LOGS)
  return { isCI, isVerbose }
}

/**
 * 应用 Vite `logLevel` 统一口径：本地 dev（`serve` 且非 `test`）或 verbose/CI 下输出 `info`，其余静默到 `warn`。
 */
export function resolveAppLogLevel(
  command: 'serve' | 'build',
  mode: string,
  env: Record<string, string | undefined> = process.env
): 'info' | 'warn' {
  const { isVerbose } = resolveBuildEnv(env)
  return (command === 'serve' && mode !== 'test') || isVerbose ? 'info' : 'warn'
}

/** 浏览器端公开包构建目标的单一事实源（与 `BROWSER_LIST` 一一对应）。 */
export const BROWSER_TARGET = ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'] as const

/** 浏览器端包与应用 `package.json#browserslist` 的单一事实源。 */
export const BROWSER_LIST = [
  'Chrome >=111',
  'Edge >=111',
  'Safari >=16.4',
  'iOS >=16.4',
  'Firefox >=128',
  'not dead'
] as const

export interface BaseTestConfig {
  readonly reporters: ['default'] | ['agent']
  readonly silent: false | 'passed-only'
  readonly env: { readonly CI: 'true' | '' }
  readonly attachmentsDir: '.vitest-attachments'
  readonly maxWorkers?: 2
}

/**
 * 仓库 Vitest 通用标量默认项，供直接展开在各包原生 `defineConfig({ test: { ...baseTestConfig() } })` 中。
 *
 * Turbo 多包并行（本地 `turbo test --concurrency=50%` 与 CI `turbo test --concurrency=2`，均会注入
 * `TURBO_HASH`）下将单包 `maxWorkers` 收敛至 `2`，避免多包并发 Chromium + jsdom 把宿主 CPU 打满导致
 * 渲染帧饥饿与 IPC 超时；单包直跑（无 `TURBO_HASH`）时省略 `maxWorkers`，沿用 Vitest 默认并行度。
 *
 * 若调用方需额外追加 `test.env` 变量，请显式合并：`env: { ...baseTestConfig().env, FOO: 'bar' }`，
 * 避免浅展开覆盖掉归一化的 `CI` 键。
 */
export function baseTestConfig(env: Record<string, string | undefined> = process.env): BaseTestConfig {
  const { isCI } = resolveBuildEnv(env)
  const isTestVerbose = isEnvFlagEnabled(env.MONO_VERBOSE_LOGS)
  const isTurbo = Boolean(env.TURBO_HASH?.trim())
  return {
    reporters: isTestVerbose ? ['default'] : ['agent'],
    silent: isTestVerbose ? false : 'passed-only',
    env: { CI: isCI ? 'true' : '' },
    attachmentsDir: '.vitest-attachments',
    ...(isTurbo ? { maxWorkers: 2 as const } : {})
  }
}
