import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vite-plus/test'

/*
 * 章程：本文件按 test-authoring 的「章程」例外成文，守 scrollbar.css 的**源码级约定**——
 * 组件内部 scrollbar 默认走覆盖式方案：`scrollbar-color` 经 var() 读主题 token、不声明
 * `::-webkit-scrollbar`、`scrollbar-width` 经 `var(--wui-scrollbar-width, auto)` 按平台分档
 * （Apple 平台保持 `auto`，Windows/Linux 由运行时同步为 `thin`）；粗指针设备回退到系统原生
 * scrollbar。每条判据都有实测变异证据：
 * - 给容器加一条 `::-webkit-scrollbar { width: 7px }` 后，同尺寸容器的
 *   `offsetWidth - clientWidth` 从 0 变 7（引擎切回经典 scrollbar 并占宽度，见 :24-28）；
 * - 漏写 `var(--wui-scrollbar-width, auto)` 时，经典平台（Windows/Linux）的 scrollbar
 *   无法通过根节点变量收窄为 `thin`。
 * 运行期几何与 token 接线的行为面在 scrollbar.browser.spec.ts；jsdom 量不到 scrollbar
 * 几何，这里只钉源码形状。改这些约定属于设计决策，请同步更新本章程与 browser 侧行为面。
 */

// 从磁盘读源码：vitest 默认把 CSS 模块处理成空模块，`?inline` / `?raw` 都返回空串，
// 组件用 `?inline` 拿到空样式也照常通过，所以只能读原文断言形状。路径以包根为基准，
// 与 vitest 的 root 一致。
const scrollbarCss = readFileSync('src/assets/scrollbar.css', 'utf8')
// 断言只看声明：注释里为了讲清楚会提到这些属性名，不能被当成声明命中。
const scrollbarDeclarations = scrollbarCss.replace(/\/\*[\s\S]*?\*\//g, '')

/** 取一份自定义属性的值。 */
function varValue(source: string, name: string): string {
  return new RegExp(`${name}\\s*:\\s*([^;]+)`).exec(source)?.[1]?.trim() ?? ''
}

describe('组件内部 scrollbar 主题', () => {
  it('走 var() 读主题 token，而不是写死颜色', () => {
    // `--wui-scrollbar-handle` 由 web-ui-theme 的外观分支提供；组件 shadow 里只有继承的
    // 自定义属性穿得过去，写成字面量会让组件内部 scrollbar 不再跟随外观切换。
    expect(varValue(scrollbarDeclarations, 'scrollbar-color')).toMatch(/^var\(--wui-scrollbar-handle/)
  })

  it('不声明 ::-webkit-scrollbar：它会让引擎改用占宽度的经典 scrollbar', () => {
    // 实测（macOS Chromium）：给容器一条 `::-webkit-scrollbar { width: 7px }` 后，
    // 同尺寸容器的 `offsetWidth - clientWidth` 从 0 变成 7，而组件内部 scrollbar 不能占布局宽度。
    // 运行期几何的守卫在 scrollbar.browser.spec.ts。
    expect(scrollbarDeclarations).not.toContain('::-webkit-scrollbar')
  })

  it('用 var(--wui-scrollbar-width, auto) 按平台控制 scrollbar-width', () => {
    // Apple 平台（macOS/iOS）保持 auto 原生粗细；Windows/Linux 由 @/shared/scrollbar 注入 thin。
    expect(varValue(scrollbarDeclarations, 'scrollbar-width')).toBe('var(--wui-scrollbar-width, auto)')
  })

  it('粗指针设备恢复系统原生 scrollbar', () => {
    const coarseRule = /@media\s*\(pointer:\s*coarse\)\s*\{\s*\.wui-scroll\s*\{([\s\S]*?)\}\s*\}/.exec(
      scrollbarDeclarations
    )?.[1]

    expect(coarseRule).toBeDefined()
    expect(varValue(coarseRule ?? '', 'scrollbar-color')).toBe('auto')
    expect(varValue(coarseRule ?? '', 'scrollbar-width')).toBe('auto')
  })
})
