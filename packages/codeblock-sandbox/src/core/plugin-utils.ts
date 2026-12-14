export interface SandboxPluginLike<Ctx extends object> {
  make(ctx: Ctx): object
}

export function runCleanupsLifo(cleanups: Array<() => void>): void {
  const snapshot = [...cleanups]
  cleanups.length = 0
  for (let i = snapshot.length - 1; i >= 0; i -= 1) {
    try {
      snapshot[i]!()
    } catch {
      // 单条清理异常绝不阻断其余资源释放
    }
  }
}

export interface ComposePluginsOptions<Ctx extends object> {
  readonly label: string
  readonly pluginContext: Ctx
  readonly coreKeys: ReadonlySet<string>
  readonly plugins: readonly SandboxPluginLike<Ctx>[]
}

/**
 * 依次执行插件并提取扁平扩展方法：
 * - 仅传入原始 `pluginContext`，防止前序插件的扩展键混入后序 `plugin.make(ctx)` 引起误报冲突；
 * - 对 `pluginContext` 中已有键按值引用 `Object.is` 区分「对象展开透传」与「插件显式覆写」，
 *   确保覆写 `getSnapshot` / `subscribe` / `getTheme` / `notifyResize` 等核心方法也会被精准拦截。
 */
export function composeSandboxPlugins<Ctx extends object>(
  options: ComposePluginsOptions<Ctx>
): Record<string, unknown> {
  const { label, pluginContext, coreKeys, plugins } = options
  const ctxRecord = pluginContext as Record<string, unknown>
  const contextKeys = new Set(Object.keys(ctxRecord))
  const extensions: Record<string, unknown> = {}

  for (const plugin of plugins) {
    const produced = plugin.make(pluginContext) as Record<string, unknown>
    for (const key of Object.keys(produced)) {
      const value = produced[key]
      if (contextKeys.has(key) && Object.is(value, ctxRecord[key])) {
        continue
      }
      if (coreKeys.has(key)) {
        throw new Error(`Sandbox ${label} plugin cannot shadow core method "${key}".`)
      }
      if (Object.hasOwn(extensions, key)) {
        throw new Error(`Sandbox ${label} plugin extension "${key}" conflicts with an existing plugin.`)
      }
      extensions[key] = value
    }
  }

  return extensions
}
