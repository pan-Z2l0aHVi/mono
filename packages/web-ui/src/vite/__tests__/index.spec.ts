import { vendorCodeSplittingGroups } from '@greypan/monorepo-kit/vite'
import { describe, expect, it } from 'vite-plus/test'

import { type WebUiCodeSplittingGroup, webUiCodeSplittingGroups } from '../index'

function collectMismatches(
  group: WebUiCodeSplittingGroup,
  cases: { shouldMatch: string[]; shouldNotMatch: string[] }
): string[] {
  const mismatches: string[] = []
  for (const id of cases.shouldMatch) {
    if (!group.test.test(id)) mismatches.push(`expected ${group.name} to match: ${id}`)
  }
  for (const id of cases.shouldNotMatch) {
    if (group.test.test(id)) mismatches.push(`expected ${group.name} not to match: ${id}`)
  }
  return mismatches
}

describe('webUiCodeSplittingGroups', () => {
  it('返回 4 个固定顺序与配置契约的分组且每次返回新数组', () => {
    const first = webUiCodeSplittingGroups()
    const second = webUiCodeSplittingGroups()

    expect(first).not.toBe(second)
    expect(first.map(group => group.name)).toEqual(['lit', 'web-ui-icons', 'web-ui-shared', 'web-ui-components'])

    for (const group of first) {
      expect(group.tags).toEqual(['$initial'])
      expect(group.includeDependenciesRecursively).toBe(false)
    }

    expect(first[0]?.priority).toBe(30)
    expect(first[1]).toMatchObject({
      priority: 25,
      minShareCount: 2,
      maxModuleSize: 16 * 1024
    })
    expect(first[2]).toMatchObject({
      priority: 20,
      minShareCount: 2
    })
    expect(first[3]).toMatchObject({
      priority: 15,
      minShareCount: 2
    })
  })

  it('lit 分组匹配 Lit 系列运行时模块（含 pnpm 与 Windows 路径）并排除虚拟模块', () => {
    const litGroup = webUiCodeSplittingGroups().find(group => group.name === 'lit')!

    expect(
      collectMismatches(litGroup, {
        shouldMatch: [
          '/repo/node_modules/lit/index.js',
          '/repo/node_modules/.pnpm/lit@3.3.0/node_modules/lit/decorators.js',
          '/repo/node_modules/.pnpm/lit-html@3.3.0/node_modules/lit-html/directives/class-map.js',
          '/repo/node_modules/lit-element/lit-element.js',
          '/repo/node_modules/@lit/reactive-element/reactive-element.js',
          '/repo/node_modules/@lit/context/index.js',
          '/repo/node_modules/@lit-labs/motion/index.js',
          'C:\\repo\\node_modules\\.pnpm\\lit@3.3.0\\node_modules\\lit\\index.js',
          '/repo/node_modules/lit/index.js?v=123'
        ],
        shouldNotMatch: [
          '/repo/packages/web-ui/dist/components/button/index.js',
          '/repo/node_modules/lite-youtube/index.js',
          '/repo/node_modules/@floating-ui/dom/dist/floating-ui.dom.mjs',
          '\0lit/index.js',
          '\0/repo/node_modules/lit/index.js'
        ]
      })
    ).toEqual([])
  })

  it('web-ui-icons 分组匹配图标模块并排除 gallery.js、非 JS 与虚拟模块', () => {
    const iconsGroup = webUiCodeSplittingGroups().find(group => group.name === 'web-ui-icons')!

    expect(
      collectMismatches(iconsGroup, {
        shouldMatch: [
          '/repo/packages/web-ui/dist/icons/generated/lucide/check.js',
          '/repo/packages/web-ui/dist/icons/generated/lucide/lucide-gallery-vertical-end.js',
          '/repo/node_modules/.pnpm/@greypan+web-ui@16.3.0/node_modules/@greypan/web-ui/dist/icons/generated/lucide/x.mjs',
          'C:\\repo\\packages\\web-ui\\dist\\icons\\generated\\lucide\\chevron-down.js',
          '/repo/packages/web-ui/dist/icons/generated/lucide/search.js?import'
        ],
        shouldNotMatch: [
          '/repo/packages/web-ui/dist/icons/gallery.js',
          '/repo/packages/web-ui/dist/icons/gallery.mjs?v=1',
          '/repo/packages/web-ui/dist/icons/generated/gallery.js',
          '/repo/packages/web-ui/dist/icons/generated/gallery.mjs',
          'C:\\repo\\packages\\web-ui\\dist\\icons\\generated\\gallery.js',
          '/repo/node_modules/@greypan/web-ui/dist/icons/generated/gallery.js?v=1',
          '/repo/packages/web-ui/dist/components/icon/index.js',
          '/repo/packages/web-ui/dist/classes/style.css',
          '\0@greypan/web-ui/dist/icons/generated/lucide/check.js',
          '\0/repo/packages/web-ui/dist/icons/generated/lucide/check.js'
        ]
      })
    ).toEqual([])
  })

  it('web-ui-shared 分组匹配 shared/classes/assets JS 模块并排除组件、CSS 与虚拟模块', () => {
    const sharedGroup = webUiCodeSplittingGroups().find(group => group.name === 'web-ui-shared')!

    expect(
      collectMismatches(sharedGroup, {
        shouldMatch: [
          '/repo/packages/web-ui/dist/shared/floating.js',
          '/repo/packages/web-ui/dist/classes/glass.css.js',
          '/repo/packages/web-ui/dist/assets/scrollbar.css.js',
          '/repo/node_modules/.pnpm/@greypan+web-ui@16.3.0/node_modules/@greypan/web-ui/dist/shared/theme.mjs',
          'C:\\repo\\packages\\web-ui\\dist\\shared\\focus-trap.js',
          '/repo/packages/web-ui/dist/shared/floating.js?v=42'
        ],
        shouldNotMatch: [
          '/repo/packages/web-ui/dist/components/button/index.js',
          '/repo/packages/web-ui/dist/components/index.js',
          '/repo/packages/web-ui/dist/classes/style.css',
          '/repo/packages/web-ui/dist/icons/generated/lucide/check.js',
          '/repo/packages/web-ui/dist/shared/theme/transition.d.ts',
          '\0@greypan/web-ui/dist/shared/floating.js',
          '\0/repo/packages/web-ui/dist/shared/floating.js'
        ]
      })
    ).toEqual([])
  })

  it('web-ui-components 分组匹配组件子目录 JS 模块并排除根 barrel、CSS、图标、共享模块与虚拟模块', () => {
    const componentsGroup = webUiCodeSplittingGroups().find(group => group.name === 'web-ui-components')!

    expect(
      collectMismatches(componentsGroup, {
        shouldMatch: [
          '/repo/packages/web-ui/dist/components/button/index.js',
          '/repo/packages/web-ui/dist/components/drawer/drawer.js',
          '/repo/node_modules/.pnpm/@greypan+web-ui@17.1.1/node_modules/@greypan/web-ui/dist/components/select/index.mjs',
          'C:\\repo\\packages\\web-ui\\dist\\components\\tooltip\\index.js',
          '/repo/packages/web-ui/dist/components/dialog/index.js?v=1'
        ],
        shouldNotMatch: [
          '/repo/packages/web-ui/dist/components/index.js',
          '/repo/packages/web-ui/dist/components/button/index.d.ts',
          '/repo/packages/web-ui/dist/components/button/style.css',
          '/repo/packages/web-ui/dist/shared/floating.js',
          '/repo/packages/web-ui/dist/icons/generated/lucide/check.js',
          '\0@greypan/web-ui/dist/components/button/index.js',
          '\0/repo/packages/web-ui/dist/components/button/index.js'
        ]
      })
    ).toEqual([])
  })
})

function priorityOf(groups: readonly { name: string; priority?: number }[], name: string): number {
  const group = groups.find(item => item.name === name)
  if (!group) throw new Error(`missing code-splitting group: ${name}`)
  if (typeof group.priority !== 'number') throw new Error(`group "${name}" is missing numeric priority`)
  return group.priority
}

describe('webUiCodeSplittingGroups 与 vendorCodeSplittingGroups 优先级偏序', () => {
  it('严格满足 framework-vendor > lit > third-party-vendor > web-ui-icons > web-ui-shared > web-ui-components', () => {
    const webUi = webUiCodeSplittingGroups()
    const litPriority = priorityOf(webUi, 'lit')
    const iconsPriority = priorityOf(webUi, 'web-ui-icons')
    const sharedPriority = priorityOf(webUi, 'web-ui-shared')
    const componentsPriority = priorityOf(webUi, 'web-ui-components')

    for (const framework of ['vue', 'react'] as const) {
      const vendors = vendorCodeSplittingGroups({
        framework,
        thirdParty: ['overlayscrollbars']
      })
      const corePriority = priorityOf(vendors, `${framework}-vendor`)
      const thirdPartyPriority = priorityOf(vendors, `${framework}-third-party-vendor`)

      expect(corePriority).toBeGreaterThan(litPriority)
      expect(litPriority).toBeGreaterThan(thirdPartyPriority)
      expect(thirdPartyPriority).toBeGreaterThan(iconsPriority)
      expect(iconsPriority).toBeGreaterThan(sharedPriority)
      expect(sharedPriority).toBeGreaterThan(componentsPriority)
    }
  })
})
