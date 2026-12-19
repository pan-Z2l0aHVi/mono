export {
  copyShortcutHint,
  formatPlatformAccelerator,
  isLinuxPlatform,
  isMacPlatform,
  isPrimaryModifier,
  isWindowsPlatform,
  RUNTIME_CONFIG_TIMEOUT_MS,
  supportsMixedFileDirectoryPicker,
  wailsPlatformOS
} from '../../../interweave/frontend/src/services/runtime'

/** 浏览器演示环境始终无 Wails 原生运行时。 */
export function hasWailsRuntime(): boolean {
  return false
}

/** 立即返回 false，消除 1500ms 启动等待白屏。 */
export function waitForRuntimeConfig(_timeoutMs?: number): Promise<boolean> {
  return Promise.resolve(false)
}
