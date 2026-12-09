import {
  defineSandboxClient,
  type SandboxClientBaseOptions,
  type SandboxClientHandle,
  type SandboxManifest
} from './base'
import { type ClientConsoleBridgeOptions, withClientConsoleBridge } from './plugins/console'

export interface MountSandboxClientOptions extends SandboxClientBaseOptions {
  /**
   * 启用 console 桥接：
   * - `false`：强制禁用（即使 URL 携带 `console=1`）；
   * - `true` 或配置对象：强制开启；
   * - `undefined`（默认）：当 URL 携带 `console=1` 时自动协商开启。
   */
  readonly consoleBridge?: boolean | ClientConsoleBridgeOptions
}

/**
 * 沙箱 Guest 引导入口：
 * - 入口处一次性将 `id`、`instance`、`theme` 与查询参数快照到闭包，严禁后续回调重读 `location.search`；
 * - 按需注入明暗基础样式、`ResizeObserver`、全局错误捕获、console 桥接，并在模块加载与执行完成后上报 `ready`。
 */
export async function mountSandboxClient(
  manifest: SandboxManifest,
  options: MountSandboxClientOptions = {}
): Promise<SandboxClientHandle> {
  const builder = defineSandboxClient(manifest, options)

  if (options.consoleBridge === false) {
    return builder.start()
  }

  if (options.consoleBridge === true) {
    return builder.use(withClientConsoleBridge()).start()
  }

  if (options.consoleBridge) {
    return builder.use(withClientConsoleBridge(options.consoleBridge)).start()
  }

  return builder.use(withClientConsoleBridge({ onlyIfRequested: true })).start()
}
