/**
 * 应用设置的外观快照中转。
 *
 * 真值在 Go 侧（backend/settings）：本 store 只缓存 Go 下发的快照，并把组件的方法调用
 * 转发成 UpdateSettings。组件只调这里的方法，不直接碰 bindings；Go 是唯一的校验与持久化方，
 * 前端不再从 localStorage 读任何设置。
 *
 * resolved appearance 仍由 web-ui-theme 自己按 `appearance` 属性算，本 store 不存派生值。
 */
import { defineStore } from 'pinia'

import {
  createSettingsRuntime,
  PLACEHOLDER_SNAPSHOT,
  type AccentPreset,
  type Appearance,
  type LocalePreference,
  type MCPState,
  type MCPStatus,
  type ResolvedLocale,
  type SettingsPatchInput,
  type SettingsResetSection,
  type SettingsRuntime,
  type Snapshot,
  type ZoomPreset
} from '@/services/settings'
import { bumpVideoThumbnailVersion } from '@/utils/library/thumbnail-state'

export type ThemeAppearance = Appearance
export type { AccentPreset, LocalePreference, MCPState, MCPStatus, ResolvedLocale, SettingsResetSection, ZoomPreset }

let latestPatchSeq = 0
let patchQueue: Promise<void> = Promise.resolve()

const PLACEHOLDER_MCP_STATUS: MCPStatus = {
  state: 'stopped',
  listenAddr: '',
  desiredPort: PLACEHOLDER_SNAPSHOT.mcpPort,
  lastError: '',
  updatedAt: ''
}

/**
 * 强调色上的前景色。Go 在快照里一并下发，前端只查表：
 * 未加载完或色板里没有该值时回白色，与 Apple prominent-action 的默认一致。
 */
export function onAccentFor(accent: string, presets: readonly AccentPreset[] = []): string {
  return presets.find(preset => preset.value === accent)?.onAccent ?? '#ffffff'
}

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    snapshot: PLACEHOLDER_SNAPSHOT as Snapshot,
    /** 内嵌 MCP 服务的实时运行态（非持久化，由 Go 经查询与事件推送同步）。 */
    mcpStatus: PLACEHOLDER_MCP_STATUS as MCPStatus,
    /** 是否已经拿到过 Go 的快照。 */
    loaded: false,
    /** 启动首次拉取是否已落定（成功或失败，或已先收到事件快照）。启动层与语种加载的唯一门控。 */
    loadSettled: false,
    /** 最近一次写入失败的原因；界面据此提示，成功后清空。 */
    error: ''
  }),
  getters: {
    locale: state => state.snapshot.locale,
    resolvedLocale: state => state.snapshot.resolvedLocale,
    locales: state => state.snapshot.locales,
    appearance: state => state.snapshot.appearance,
    accent: state => state.snapshot.accent,
    reducedMotion: state => state.snapshot.reducedMotion,
    videoThumbnailRandomFrame: state => state.snapshot.videoThumbnailRandomFrame,
    minimizeToTrayOnClose: state => state.snapshot.minimizeToTrayOnClose,
    autoLaunch: state => state.snapshot.autoLaunch,
    autoCheckUpdates: state => state.snapshot.autoCheckUpdates,
    mcpEnabled: state => state.snapshot.mcpEnabled,
    mcpPort: state => state.snapshot.mcpPort,
    presets: state => state.snapshot.presets,
    zoom: state => state.snapshot.zoom,
    uiFontSize: state => state.snapshot.uiFontSize,
    codeFontSize: state => state.snapshot.codeFontSize,
    zoomPresets: state => state.snapshot.zoomPresets,
    /** 启动期一次性警告；界面取走后由 takeWarnings 清空。 */
    warnings: state => state.snapshot.warnings
  },
  actions: {
    /** 用 Go 快照整体覆盖本地缓存。事件与初次拉取走同一入口。 */
    applySnapshot(snapshot: Snapshot) {
      const prevLoaded = this.loaded
      const prevRandomFrame = this.snapshot.videoThumbnailRandomFrame
      this.snapshot = snapshot
      this.loaded = true
      this.loadSettled = true
      if (prevLoaded && prevRandomFrame !== snapshot.videoThumbnailRandomFrame) {
        bumpVideoThumbnailVersion()
      }
    },
    /** 用 Go 推送或拉取的运行态覆盖本地缓存。 */
    applyMCPStatus(status: MCPStatus) {
      this.mcpStatus = status
    },
    /** 取走一次性警告并清空，避免重启提示在会话内重复弹出。 */
    takeWarnings(): string[] {
      const warnings = this.snapshot.warnings
      if (warnings.length === 0) return []
      this.snapshot = { ...this.snapshot, warnings: [] }
      return warnings
    },
    /** 取走最近的错误并清空；界面提示一次后调用，避免同一原因每次重渲染都弹。 */
    takeError(): string {
      const error = this.error
      if (error) this.error = ''
      return error
    },
    async load(runtime: SettingsRuntime = createSettingsRuntime()) {
      try {
        this.applySnapshot(await runtime.get())
      } catch (cause) {
        // 读不到就按本地兜底继续启动：界面上以默认外观呈现，原因记在 error 里。
        // 冷启动阶段 wuchale 语言包尚未就绪时译文兜底可能为空串，需保证静态非空回退。
        this.error = describeError(cause, '读取设置失败') || 'Failed to load settings'
      } finally {
        this.loadSettled = true
      }
    },
    async loadMCPStatus(runtime: SettingsRuntime = createSettingsRuntime()) {
      try {
        this.applyMCPStatus(await runtime.getMCPStatus())
      } catch {
        // 运行态查询失败不阻塞设置面板；保持现有缓存即可。
      }
    },
    async setLocale(locale: LocalePreference, runtime?: SettingsRuntime) {
      await this.patch({ locale }, runtime)
    },
    async setAppearance(appearance: ThemeAppearance, runtime?: SettingsRuntime) {
      await this.patch({ appearance }, runtime)
    },
    async setAccent(accent: string, runtime?: SettingsRuntime) {
      await this.patch({ accent }, runtime)
    },
    async setReducedMotion(reduced: boolean, runtime?: SettingsRuntime) {
      await this.patch({ reducedMotion: reduced }, runtime)
    },
    async setVideoThumbnailRandomFrame(enabled: boolean, runtime?: SettingsRuntime) {
      await this.patch({ videoThumbnailRandomFrame: enabled }, runtime)
    },
    async setMinimizeToTrayOnClose(enabled: boolean, runtime?: SettingsRuntime) {
      await this.patch({ minimizeToTrayOnClose: enabled }, runtime)
    },
    async setAutoLaunch(enabled: boolean, runtime?: SettingsRuntime) {
      await this.patch({ autoLaunch: enabled }, runtime)
    },
    async setAutoCheckUpdates(enabled: boolean, runtime?: SettingsRuntime) {
      await this.patch({ autoCheckUpdates: enabled }, runtime)
    },
    async setMCPEnabled(enabled: boolean, runtime?: SettingsRuntime) {
      await this.patch({ mcpEnabled: enabled }, runtime)
    },
    async setMCPPort(port: number, runtime?: SettingsRuntime) {
      await this.patch({ mcpPort: port }, runtime)
    },
    async retryMCP(runtime: SettingsRuntime = createSettingsRuntime()) {
      this.error = ''
      try {
        await runtime.retryMCP()
      } catch (cause) {
        this.error = describeError(cause, '重试 MCP 服务失败')
      }
    },
    async setZoom(zoom: number, runtime?: SettingsRuntime) {
      await this.patch({ zoom }, runtime)
    },
    async setUIFontSize(uiFontSize: number, runtime?: SettingsRuntime) {
      await this.patch({ uiFontSize }, runtime)
    },
    async setCodeFontSize(codeFontSize: number, runtime?: SettingsRuntime) {
      await this.patch({ codeFontSize }, runtime)
    },
    /**
     * 写一次设置。成功后用返回的快照覆盖，失败则保留 Go 已回滚的状态并记下原因——
     * 界面不能显示一个磁盘上并不存在的设置。
     *
     * 通过串行队列 + 单调序号保序：频繁快速切换开关时，前序请求尚未落地前后续请求按序排队，
     * 且只有最后一次提交的结果会回写本地快照，避免旧响应覆盖新状态。
     *
     * runtime 可选只是为了测试能注入假实现；生产路径一律走默认的 createSettingsRuntime()。
     */
    async patch(patch: SettingsPatchInput, runtime: SettingsRuntime = createSettingsRuntime()) {
      await this.commit(runtime, () => runtime.update(patch))
    },
    /** 恢复指定分区默认值；省略/空数组恢复全部设置。与 patch() 共用串行队列，避免快速切换后乱序覆盖。 */
    async resetSettings(sections: SettingsResetSection[] = [], runtime: SettingsRuntime = createSettingsRuntime()) {
      await this.commit(runtime, () => runtime.resetSettings(sections))
    },
    /** 串行提交一次设置写入；失败时记录原因并回读磁盘真实状态。 */
    async commit(runtime: SettingsRuntime, write: () => Promise<Snapshot>) {
      const seq = ++latestPatchSeq
      const task = patchQueue.then(async () => {
        this.error = ''
        try {
          const next = await write()
          if (seq === latestPatchSeq) {
            this.applySnapshot(next)
          }
        } catch (cause) {
          if (seq === latestPatchSeq) {
            this.error = describeError(cause, '保存设置失败')
            // 写入失败时回读一次，让界面回到磁盘上的真实状态。
            await this.load(runtime)
          }
        }
      })
      patchQueue = task.catch(() => {})
      await task
    }
  }
})

function describeError(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message.trim()) return cause.message
  return fallback
}
