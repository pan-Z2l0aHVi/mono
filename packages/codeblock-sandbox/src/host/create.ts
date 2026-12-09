import { defineSandboxHost, type SandboxHost, type SandboxHostBaseOptions } from './base'
import { withAutoHeight } from './plugins/auto-height'
import { type HostConsoleBridgeOptions, type SandboxConsoleApi, withHostConsoleBridge } from './plugins/console'
import { type LoadTimeoutOptions, withLoadTimeout } from './plugins/timeout'

export interface SandboxHostOptions extends SandboxHostBaseOptions {
  /** 是否在 `attach(frame)` 后自动同步 `frame.style.height`，默认 `true`。 */
  readonly autoHeight?: boolean
  /** 加载超时保护；仅当 `ms` 为有限正数时启用。 */
  readonly loadTimeout?: number | LoadTimeoutOptions
  /** 启用双端 console 桥接（Host 自动在 URL 附带 `console=1` 协商激活 Guest 拦截）。 */
  readonly consoleBridge?: boolean | HostConsoleBridgeOptions
}

/** 创建框架无关的同源 iframe 沙箱 Host 实例。 */
export function createSandboxHost(
  options: SandboxHostOptions & { readonly consoleBridge: true | HostConsoleBridgeOptions }
): SandboxHost & SandboxConsoleApi
export function createSandboxHost(options: SandboxHostOptions & { readonly consoleBridge?: false }): SandboxHost
export function createSandboxHost(
  options: SandboxHostOptions & { readonly consoleBridge?: boolean | HostConsoleBridgeOptions }
): SandboxHost & Partial<SandboxConsoleApi>
export function createSandboxHost(options: SandboxHostOptions): SandboxHost & Partial<SandboxConsoleApi> {
  let builder = defineSandboxHost(options)

  if (options.autoHeight ?? true) {
    builder = builder.use(withAutoHeight())
  }
  if (options.loadTimeout !== undefined) {
    builder = builder.use(withLoadTimeout(options.loadTimeout))
  }
  if (options.consoleBridge) {
    const consoleOpts = options.consoleBridge === true ? {} : options.consoleBridge
    return builder.use(withHostConsoleBridge(consoleOpts)).make()
  }

  return builder.make()
}
