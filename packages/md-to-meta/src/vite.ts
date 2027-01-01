import path from 'node:path'

import type { Plugin, ViteDevServer } from 'vite'

import type { DerivedFence, FenceDeriveFn, FenceDeriveInput } from './contract'
import { renderCss } from './highlight/theme-css'
import { checkArtifacts, writeArtifacts } from './node/emit'
import { generate, resolveGenerateOptionsList } from './node/generate'
import type { GenerateResult, MdToMetaCodeblockOptions, MdToMetaOptions, ResolvedOptions } from './node/types'

/** markdown 常被编辑器连写保存，一次改动会连着来几串事件；合成一次生成就够了。 */
const REGEN_DEBOUNCE_MS = 50

export type {
  DerivedFence,
  FenceDeriveFn,
  FenceDeriveInput,
  MdToMetaCodeblockOptions,
  MdToMetaOptions,
  ResolvedOptions
}

/**
 * 测试期只判不改、其余落盘。env 的读取收在插件工厂一处（`mdToMeta` 里解析一次），判定本身是
 * 纯函数可单测。语义按现状钉死：`VITEST` 非空即 check（值不解释），空串与缺席都判 write。
 */
export function resolveArtifactsMode(env: { VITEST?: string | undefined }): 'check' | 'write' {
  return env.VITEST ? 'check' : 'write'
}

/**
 * 测试期校验通过时是否静默：与全仓 `MONO_VERBOSE_LOGS` 归一化口径一致（空串、`0`、`false` 视作静默）。
 * 失败分支仍无条件抛错，不受该开关影响。
 */
export function resolveCheckQuiet(env: { MONO_VERBOSE_LOGS?: string | undefined }): boolean {
  return ['', '0', 'false'].includes(env.MONO_VERBOSE_LOGS ?? '')
}

/**
 * 判据只有一处：测试期只判不改，dev 与 build 期落盘。两条产出路径（`buildStart` 与 watcher 触发的
 * `regenerate`）都走它——判据若只贴在其中一条上，另一条就会在测试期改写工作区。
 * 落盘不自己发 HMR：字节写进产物目录后，宿主自己的 watcher 会接住这次改动。
 */
function applyArtifacts(mode: 'check' | 'write', result: GenerateResult, checkQuiet: boolean): void {
  if (mode === 'check') checkArtifacts(result.files, result.output, { quiet: checkQuiet })
  else writeArtifacts(result.files, result.output)
}

/**
 * `virtual:mdm-theme.css` 的模块 id：宿主应用经它导入与 `renderCss` 同源的 `.mdm-*` 主题样式。
 */
export const MDM_THEME_MODULE_ID = 'virtual:mdm-theme.css'

export interface MdToMetaThemeOptions {
  /** 深色外观祖先选择器；省略时仅输出浅色规则。 */
  readonly darkSelector?: string
}

/**
 * 主题 CSS 插件：把 `renderCss(darkSelector)` 挂成虚拟模块，构建期落地为普通样式表，
 * 不往磁盘生成冗余 `theme.css`，也不经运行时注入 `document.head`。与 `mdToMeta` 生成插件完全正交。
 */
export function mdToMetaTheme(options: MdToMetaThemeOptions = {}): Plugin {
  const moduleId = `\0${MDM_THEME_MODULE_ID}`
  return {
    name: 'md-to-meta:mdm-theme',
    resolveId(id) {
      return id === MDM_THEME_MODULE_ID ? moduleId : null
    },
    load(id) {
      return id === moduleId ? renderCss(options.darkSelector) : null
    }
  }
}

/**
 * 把生成挂到 Vite 生命周期上：dev 启动与 build 都跑一遍，产物目录被 watcher 之外的原因改动后
 * 由下一次生成收敛。支持传入单份配置或配置数组，多组配置共享同一套 watcher 监听并在 `buildStart`
 * 内并行生成。
 *
 * 测试期只判不改（`checkArtifacts`），理由见 `node/emit.ts`；dev 与 build 期落盘（`writeArtifacts`）。
 * 测试档的判定在 `resolveArtifactsMode`，插件实例化时解析一次。
 */
export function mdToMeta(options: MdToMetaOptions | readonly MdToMetaOptions[]): Plugin {
  // env 只在这里读一次，两条产出路径共用同一个 mode 与 quiet 判定，测试期才不会漏判或反复刷屏。
  const artifactsMode = resolveArtifactsMode(process.env)
  const checkQuiet = resolveCheckQuiet(process.env)
  let resolvedList: ResolvedOptions[] | undefined
  const requireResolved = () => {
    if (!resolvedList) throw new Error('md-to-meta: 插件钩子在 configResolved 之前被调用')
    return resolvedList
  }

  async function runAll(entries: readonly ResolvedOptions[]) {
    const results = await Promise.all(entries.map(entry => generate(entry)))
    for (const result of results) applyArtifacts(artifactsMode, result, checkQuiet)
  }

  async function regenerate(server: ViteDevServer) {
    try {
      await runAll(requireResolved())
    } catch (error) {
      server.config.logger.error(`[md-to-meta] 生成失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return {
    name: 'md-to-meta',

    configResolved(config) {
      resolvedList = resolveGenerateOptionsList(config.root, options)
    },

    // 顺序化前置落盘：确保下游 post 阶段的沙箱插件在扫描 *.meta.js 时全部产物已就绪。
    buildStart: {
      order: 'pre',
      sequential: true,
      async handler() {
        await runAll(requireResolved())
      }
    },

    configureServer(server) {
      const entries = requireResolved()
      if (entries.length === 0) return
      // input 命中的 markdown 可能不在 app root 的默认 watch 面里，要显式加进来。
      const watchPaths = new Set<string>()
      for (const entry of entries) {
        for (const pattern of entry.input) {
          watchPaths.add(path.resolve(entry.root, pattern.replace(/^\.\//, '')))
        }
      }
      server.watcher.add([...watchPaths])
      let timer: ReturnType<typeof setTimeout> | undefined
      const schedule = (file: string) => {
        // 本插件的 input 只接受 .md，产物目录里不会有这种文件，按后缀过滤足够精确。
        if (!file.endsWith('.md')) return
        clearTimeout(timer)
        timer = setTimeout(() => void regenerate(server), REGEN_DEBOUNCE_MS)
      }
      for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, schedule)
    }
  }
}
