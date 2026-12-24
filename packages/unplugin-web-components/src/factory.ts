import { rust } from '@greypan/js-kit'
import { kebabCase, pascalCase } from 'change-case'
import type { UnpluginOptions } from 'unplugin'

import { transformReactCode } from './transforms/react'
import { transformVueCode } from './transforms/vue'

export interface UnpluginWebComponentsOptions {
  tagPrefix: string
  packageName: string
  sideEffects?: boolean
  withStyle?: string
  /**
   * 是否在服务端渲染（SSR）构建阶段继续注入组件导入。
   * - `true`（默认）：保持原有行为，在客户端与 SSR 构建中均注入组件导入，避免 React/Vue SSR 中 PascalCase 标签缺失标识符绑定；
   * - `false`：在 Vite SSR 环境（Vite 6+ `environment.config.consumer === 'server'` 或 Vite 5 `options.ssr === true`）
   *   及 Webpack 纯 Node target 下跳过自动注入，适用于尚未适配 SSR 的第三方 Web Components 库。
   */
  ssr?: boolean
}

// 移除不参与元素解析的区域，避免其中的伪 tag 触发无效导入。替换顺序有依赖：
// 先剥带引号属性值——其中的尖括号是属性文本而非 tag，若不先移除，属性值里的 `<script>`
// 等字面量会被当作 RAWTEXT 起点、吞掉其后直到 EOF 的真实组件 tag；再剥 RAWTEXT/字符数据
// 元素整体（script/style/xmp/iframe/noembed/noframes/noscript 原始文本，title/textarea
// 字符数据）；最后剥注释。未闭合区域通常匹配到 EOF（注释内伪 RAWTEXT 起点是已知限制）。
// 其余标记（含 <template> 内容）保留。
function stripHtmlAttributeValues(html: string): string {
  const chars = html.split('')
  let inStartTag = false
  let quote: '"' | "'" | undefined

  for (let i = 0; i < html.length; i++) {
    const char = html[i]
    if (quote) {
      if (char === quote) quote = undefined
      chars[i] = ' '
      continue
    }

    if (!inStartTag) {
      if (char === '<' && /[A-Za-z]/.test(html[i + 1] ?? '')) inStartTag = true
      continue
    }

    if (char === '>') {
      inStartTag = false
    } else if (char === '"' || char === "'") {
      quote = char
      chars[i] = ' '
    }
  }

  return chars.join('')
}

function stripHtmlNoise(html: string): string {
  return stripHtmlAttributeValues(html)
    .replace(/<(script|style|title|textarea|xmp|iframe|noembed|noframes|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
}

// tagPrefix 来自用户 options：拼入正则前必须转义，防止元字符破坏匹配
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isWebpackNodeTarget(target: unknown): boolean {
  const targets = Array.isArray(target) ? target : typeof target === 'string' ? [target] : []
  return targets.some(
    t => typeof t === 'string' && (t === 'node' || t === 'async-node' || /^(?:async-)?node\d+(?:\.\d+)?$/.test(t))
  )
}

export const factory = (options: UnpluginWebComponentsOptions): UnpluginOptions => {
  const { tagPrefix, packageName, sideEffects = false, withStyle, ssr = true } = options

  const kebabTagPrefix = kebabCase(tagPrefix)
  const pascalTagPrefix = pascalCase(tagPrefix)

  const kebabReg = new RegExp(`<\\s*${escapeRegExp(kebabTagPrefix)}-([a-z0-9-]+)(?=[\\s/>])`, 'gi')
  // 后缀允许单字母（<WebUiA />）；组件目录与导出名均派生自捕获组，kebabCase('A') -> 'a'
  const pascalReg = new RegExp(`<\\s*${escapeRegExp(pascalTagPrefix)}([A-Z][a-zA-Z0-9]*)(?=[\\s/>])`, 'g')

  function makeImports(code: string, detectPascal = true): rust.Result<string, Error> {
    const dirs = new Set<string>()
    // 用 matchAll 而非共享 g-flag 正则 + exec：避免跨 transform 调用残留 lastIndex，
    // 使同一正则被复用多次时匹配起点漂移
    for (const match of code.matchAll(kebabReg)) {
      // HTML/Vue 模板 tag 名大小写不敏感，捕获名统一小写，避免导入路径携带大小写
      // （如 <web-ui-Button> 归一到 components/button，在大小写敏感文件系统上才可解析）
      dirs.add(match[1].toLowerCase())
    }
    if (detectPascal) {
      for (const match of code.matchAll(pascalReg)) {
        dirs.add(kebabCase(match[1]))
      }
    }

    if (!dirs.size) {
      return rust.err(new Error('No components found.'))
    }

    const imports = [...dirs]
      .map(dir => {
        const exportName = `${pascalTagPrefix}${pascalCase(dir)}`
        const style = withStyle ? `\nimport '${packageName}/components/${dir}/${withStyle}';` : ''
        return sideEffects
          ? `import '${packageName}/components/${dir}'${style};`
          : `import { ${exportName} } from '${packageName}/components/${dir}'${style};`
      })
      .join('\n')

    return rust.ok(imports)
  }

  let skipWebpackTransform = false

  function transformCode(code: string, id: string) {
    if (id.includes('node_modules')) return
    // 用真实匹配用的正则做预筛，而不是大小写敏感的子串检查：模块源码里的大写/混合大小写
    // kebab tag（<WEB-UI-BUTTON>）contains('web-ui') 为假，会被预筛挡在 kebabReg 之前。
    // String#search 对 g-flag 正则不写 lastIndex，预筛不会污染 makeImports 的 matchAll 起点
    if (code.search(kebabReg) < 0 && code.search(pascalReg) < 0) return
    if (!/\.(vue|jsx|tsx)$/.test(id)) return

    const imports = makeImports(code)
    if (!imports.ok) return

    if (id.endsWith('.vue')) {
      return { code: transformVueCode(code, imports.value) }
    }

    if (id.endsWith('.tsx') || id.endsWith('.jsx')) {
      return { code: transformReactCode(code, imports.value) }
    }
  }

  return {
    name: 'unplugin-web-components',
    enforce: 'pre' as const,

    transform(code: string, id: string) {
      if (skipWebpackTransform) return
      return transformCode(code, id)
    },

    webpack(compiler) {
      skipWebpackTransform = !ssr && isWebpackNodeTarget(compiler.options?.target)
    },

    // Vite 专属：
    // 1. 覆写 transform 以识别 Vite 6+ Environment API 与 Vite 5 `options.ssr`，支持 `ssr: false` 跳过服务端注入；
    // 2. 为 Vite 处理的 HTML 入口（index.html 等构建入口）注入组件导入脚本。
    // HTML 必须经 Vite 构建或开发服务器处理；public/ 静态文件与直接双击打开的文件不受支持。
    // Webpack 适配器不提供 HTML 注入，仍只做模块源码转换。
    vite: {
      transform(
        this: { environment?: { config?: { consumer?: string } } },
        code: string,
        id: string,
        transformOptions?: { ssr?: boolean }
      ) {
        const isServer = this?.environment?.config?.consumer === 'server' || transformOptions?.ssr === true
        if (!ssr && isServer) return
        return transformCode(code, id)
      },
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) => {
          // HTML tag 名大小写不敏感，解析器统一小写化：先把可扫描区域整体小写，
          // 使 <WEB-UI-BUTTON>/<web-ui-Button> 等变体归一到 web-ui-button 并匹配 fast-path；
          // 驼峰/帕斯卡命名（<WebUiButton>）小写后是另一个 tag 名，仍不识别
          const markup = stripHtmlNoise(html).toLowerCase()
          if (!markup.includes(kebabTagPrefix)) return html
          const imports = makeImports(markup, false)
          if (!imports.ok) return html
          return [
            {
              tag: 'script',
              attrs: { type: 'module' },
              children: imports.value,
              injectTo: 'head-prepend'
            }
          ]
        }
      }
    }
  }
}
