import path from 'node:path'

import type { Plugin, ViteDevServer } from 'vite'

import { checkArtifacts, writeArtifacts } from './emit'
import { generate } from './generate'
import { renderCss } from './render'
import type { GenerateResult, MdToMetaOptions, ResolvedOptions } from './types'

/** markdown 常被编辑器连写保存，一次改动会连着来几串事件；合成一次生成就够了。 */
const REGEN_DEBOUNCE_MS = 50

/**
 * Vite 侧配置 → 生成器配置：把相对 root 的路径解析成绝对路径。CI 的 check-generated 也调这一处，
 * 配置解析只有这一个口径。
 */
export function resolveGenerateOptions(root: string, options: MdToMetaOptions): ResolvedOptions {
  return {
    root,
    input: typeof options.input === 'string' ? [options.input] : [...options.input],
    output: path.resolve(root, options.output),
    exec: options.exec ? [...options.exec] : [],
    darkSelector: options.darkSelector,
    ...(options.derive ? { derive: options.derive } : {})
  }
}

/**
 * 测试期只判不改、其余落盘。env 的读取收在插件工厂一处（`mdToMeta` 里解析一次），判定本身是
 * 纯函数可单测。语义按现状钉死：`VITEST` 非空即 check（值不解释），空串与缺席都判 write。
 */
export function resolveArtifactsMode(env: { VITEST?: string | undefined }): 'check' | 'write' {
  return env.VITEST ? 'check' : 'write'
}

/**
 * 判据只有一处：测试期只判不改，dev 与 build 期落盘。两条产出路径（`buildStart` 与 watcher 触发的
 * `regenerate`）都走它——判据若只贴在其中一条上，另一条就会在测试期改写工作区。
 * 落盘不自己发 HMR：字节写进产物目录后，宿主自己的 watcher 会接住这次改动。
 */
function applyArtifacts(mode: 'check' | 'write', result: GenerateResult): void {
  if (mode === 'check') checkArtifacts(result.files, result.output)
  else writeArtifacts(result.files, result.output)
}

/**
 * `virtual:mdm-theme.css` 的模块 id：浏览器消费方经它拿与生成产物同一份 `renderCss` 产出的主题 CSS。
 */
export const MDM_THEME_MODULE_ID = 'virtual:mdm-theme.css'

export interface MdmThemeOptions {
  /** 深色选择器；与 `MdToMetaOptions.darkSelector` 同语义，宿主 DOM 的概念，包内不给默认值。 */
  darkSelector?: string
}

/**
 * 主题 CSS 插件：把 `renderCss(darkSelector)` 挂成虚拟模块，构建期落地为普通样式表，
 * 不经运行时注入 `document.head`，宿主也不手写 `.mdm-*` CSS。与生成产物（每份 output 一份
 * `theme.css`）同源，只是服务运行时消费方；生成路径不经此插件。
 */
export function mdmThemePlugin(options: MdmThemeOptions = {}): Plugin {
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
 * 由下一次生成收敛。每个宿主实例化一次、各自一个 output。
 *
 * 测试期只判不改（`checkArtifacts`），理由见 `emit.ts`；dev 与 build 期落盘（`writeArtifacts`）。
 * 测试档的判定在 `resolveArtifactsMode`，插件实例化时解析一次。
 */
export function mdToMeta(options: MdToMetaOptions): Plugin {
  // env 只在这里读一次，两条产出路径共用同一个 mode，测试期才不会有一条漏判去改写工作区。
  const artifactsMode = resolveArtifactsMode(process.env)
  let resolved: ResolvedOptions | undefined
  const requireResolved = () => {
    if (!resolved) throw new Error('md-to-meta: 插件钩子在 configResolved 之前被调用')
    return resolved
  }

  async function regenerate(server: ViteDevServer) {
    try {
      applyArtifacts(artifactsMode, await generate(requireResolved()))
    } catch (error) {
      server.config.logger.error(`[md-to-meta] 生成失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return {
    name: 'md-to-meta',

    configResolved(config) {
      resolved = resolveGenerateOptions(config.root, options)
    },

    // 顺序化前置落盘：确保下游 post 阶段的沙箱插件在扫描 *.meta.js 时全部产物已就绪。
    buildStart: {
      order: 'pre',
      sequential: true,
      async handler() {
        applyArtifacts(artifactsMode, await generate(requireResolved()))
      }
    },

    configureServer(server) {
      const generation = requireResolved()
      // input 命中的 markdown 可能不在 app root 的默认 watch 面里，要显式加进来。
      server.watcher.add(generation.input.map(pattern => path.resolve(generation.root, pattern.replace(/^\.\//, ''))))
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
