import type { RouteMeta } from 'vue-router'

import type { DevKitPkg } from '@/router/meta'

export interface DevKitRouteSeoMetaInput {
  readonly path: string
  readonly locale: 'zh-CN' | 'en'
  readonly meta?: RouteMeta
  readonly isNotFound?: boolean
}

export interface DevKitRouteSeoMeta {
  readonly title: string
  readonly description: string
}

const PKG_DESCRIPTIONS_ZH: Record<DevKitPkg, string> = {
  'js-kit': '适用于浏览器、Node.js 与 Worker 的零依赖 TypeScript 通用工具集',
  'browser-kit': '面向现代浏览器的零依赖运行时与交互工具集',
  'deps-reload': '面向 Monorepo 开发的 workspace 依赖变更自动热重载插件',
  'unplugin-web-components': '跨框架 Web Components 自动按需引入与类型声明插件',
  'codeblock-sandbox': '基于隔离 iframe 与按需构建的交互式代码块预览沙箱'
}

const PKG_DESCRIPTIONS_EN: Record<DevKitPkg, string> = {
  'js-kit': 'zero-dependency TypeScript utility library for browser, Node.js, and Worker runtimes',
  'browser-kit': 'zero-dependency modern browser runtime and interaction utilities',
  'deps-reload': 'workspace dependency hot-reload Vite plugin for monorepo development',
  'unplugin-web-components': 'auto-import and type declaration plugin for cross-framework Web Components',
  'codeblock-sandbox': 'isolated iframe interactive codeblock preview sandbox'
}

const DEV_KIT_PKG_SET = new Set<string>([
  'js-kit',
  'browser-kit',
  'deps-reload',
  'unplugin-web-components',
  'codeblock-sandbox'
])

function isDevKitPkg(value: string): value is DevKitPkg {
  return DEV_KIT_PKG_SET.has(value)
}

/**
 * 从当前路由路径、路由元数据与语种同步派生 `Dev Kit` 页面的回退标题与双语 SEO description。
 * 子页面通过 `useHead` 更新 `<title>` 后，由外层壳体的 `<title>` 观察器将最终渲染标题同步到 OG/Twitter 标签。
 */
export function resolveDevKitRouteSeoMeta(input: DevKitRouteSeoMetaInput): DevKitRouteSeoMeta {
  const { path, locale, meta, isNotFound } = input
  const isEn = locale === 'en'
  const normalizedPath = path.replace(/^\/+/, '').replace(/\/+$/, '')

  if (isNotFound) {
    return {
      title: isEn ? 'Page Not Found · Dev Kit' : '页面未找到 · Dev Kit',
      description: isEn ? 'Page not found · GreyPan Dev Kit documentation.' : '页面未找到 · GreyPan Dev Kit 文档。'
    }
  }

  if (!normalizedPath || normalizedPath === 'home') {
    return {
      title: isEn ? 'Overview · Dev Kit' : '总览 · Dev Kit',
      description: isEn
        ? 'GreyPan Dev Kit documentation for zero-dependency TypeScript libraries and Vite plugins: @greypan/js-kit, @greypan/browser-kit, deps-reload, unplugin-web-components, and codeblock-sandbox.'
        : 'GreyPan Dev Kit 零框架依赖 TypeScript 工具库与构建插件文档中心：涵盖 @greypan/js-kit、@greypan/browser-kit、deps-reload、unplugin-web-components 与 codeblock-sandbox。'
    }
  }

  const [firstSeg = '', secondSeg = ''] = normalizedPath.split('/')
  const pkg = meta?.nav?.section ?? (isDevKitPkg(firstSeg) ? firstSeg : undefined)

  if (pkg && secondSeg === 'getting-started') {
    return {
      title: isEn ? `${pkg} Getting Started · Dev Kit` : `${pkg} 快速开始 · Dev Kit`,
      description: isEn
        ? `@greypan/${pkg} installation and getting started guide: ${PKG_DESCRIPTIONS_EN[pkg]}.`
        : `@greypan/${pkg} 安装与快速上手指南：${PKG_DESCRIPTIONS_ZH[pkg]}。`
    }
  }

  if (pkg && secondSeg === 'changelog') {
    return {
      title: isEn ? `${pkg} Changelog · Dev Kit` : `${pkg} 更新日志 · Dev Kit`,
      description: isEn
        ? `@greypan/${pkg} release notes and changelog history.`
        : `@greypan/${pkg} 版本发布记录与变更说明。`
    }
  }

  if (pkg && meta?.nav?.label) {
    const label = meta.nav.label
    const keywords = meta.search?.keywords?.trim()
    return {
      title: `${label} · ${pkg} · Dev Kit`,
      description: isEn
        ? `@greypan/${pkg} ${label} module documentation and interactive examples (${PKG_DESCRIPTIONS_EN[pkg]}).`
        : keywords
          ? `@greypan/${pkg} ${label} 模块文档（${keywords}）：${PKG_DESCRIPTIONS_ZH[pkg]}。`
          : `@greypan/${pkg} ${label} 模块文档：${PKG_DESCRIPTIONS_ZH[pkg]}。`
    }
  }

  const fallbackLabel = (isEn ? meta?.search?.en : meta?.search?.zh) || secondSeg || firstSeg || 'Dev Kit'
  return {
    title: `${fallbackLabel} · Dev Kit`,
    description: isEn
      ? `${fallbackLabel} · GreyPan Dev Kit documentation and interactive examples.`
      : `${fallbackLabel} · GreyPan Dev Kit 文档与交互示例。`
  }
}
