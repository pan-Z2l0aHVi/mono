import { describe, expect, it } from 'vite-plus/test'

import { type VendorCodeSplittingGroup, vendorCodeSplittingGroups } from '../vendor-code-splitting'

function collectMismatches(
  group: VendorCodeSplittingGroup,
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

describe('vendorCodeSplittingGroups', () => {
  it('返回固定命名、优先级与首屏契约，且省略 includeDependenciesRecursively', () => {
    const vueGroups = vendorCodeSplittingGroups({
      framework: 'vue',
      thirdParty: ['@tanstack/vue-query', 'overlayscrollbars']
    })
    const vueGroupsAgain = vendorCodeSplittingGroups({
      framework: 'vue',
      thirdParty: ['@tanstack/vue-query', 'overlayscrollbars']
    })

    expect(vueGroups).not.toBe(vueGroupsAgain)
    expect(vueGroups.map(group => group.name)).toEqual(['vue-vendor', 'vue-third-party-vendor'])
    expect(vueGroups.map(group => group.priority)).toEqual([35, 28])

    for (const group of vueGroups) {
      expect(group.tags).toEqual(['$initial'])
      expect('includeDependenciesRecursively' in group).toBe(false)
    }

    const reactGroups = vendorCodeSplittingGroups({
      framework: 'react',
      thirdParty: ['@tanstack/react-router', 'zustand']
    })
    expect(reactGroups.map(group => group.name)).toEqual(['react-vendor', 'react-third-party-vendor'])
    expect(reactGroups.map(group => group.priority)).toEqual([35, 28])
  })

  it('thirdParty 为空数组时仅返回框架核心 vendor 分组', () => {
    const groups = vendorCodeSplittingGroups({ framework: 'vue', thirdParty: [] })
    expect(groups.map(group => group.name)).toEqual(['vue-vendor'])
    expect(groups[0]?.priority).toBe(35)
  })

  it('vue-vendor 与 vue-third-party-vendor 正确匹配 Linux/Windows pnpm 路径并排除 CSS 与虚拟模块', () => {
    const [coreGroup, thirdPartyGroup] = vendorCodeSplittingGroups({
      framework: 'vue',
      thirdParty: ['@tanstack/vue-query', '@vueuse', 'overlayscrollbars', 'overlayscrollbars-vue', 'virtua']
    })

    expect(
      collectMismatches(coreGroup!, {
        shouldMatch: [
          '/repo/node_modules/.pnpm/vue@3.5.30/node_modules/vue/dist/vue.runtime.esm-bundler.js',
          '/repo/node_modules/.pnpm/@vue+runtime-core@3.5.30/node_modules/@vue/runtime-core/dist/runtime-core.esm-bundler.js',
          '/repo/node_modules/vue-router/dist/vue-router.mjs',
          '/repo/node_modules/pinia/dist/pinia.mjs?v=123',
          'C:\\repo\\node_modules\\.pnpm\\vue@3.5.30\\node_modules\\vue\\dist\\vue.runtime.esm-bundler.js'
        ],
        shouldNotMatch: [
          '/repo/node_modules/vue-i18n/dist/vue-i18n.mjs',
          '/repo/node_modules/@vueuse/core/index.mjs',
          '/repo/node_modules/vue/style.css',
          '\0/repo/node_modules/vue/dist/vue.runtime.esm-bundler.js'
        ]
      })
    ).toEqual([])

    expect(
      collectMismatches(thirdPartyGroup!, {
        shouldMatch: [
          '/repo/node_modules/.pnpm/@tanstack+vue-query@5.108.5/node_modules/@tanstack/vue-query/build/modern/index.js',
          'C:\\repo\\node_modules\\.pnpm\\@tanstack+vue-query@5.108.5\\node_modules\\@tanstack\\vue-query\\build\\modern\\index.js',
          '/repo/node_modules/@vueuse/core/index.mjs',
          '/repo/node_modules/overlayscrollbars/overlayscrollbars.esm.js',
          '/repo/node_modules/overlayscrollbars-vue/overlayscrollbars-vue.esm.js?import',
          '/repo/node_modules/virtua/lib/vue/index.js'
        ],
        shouldNotMatch: [
          '/repo/node_modules/@tanstack/vue-form/dist/esm/index.js',
          '/repo/node_modules/overlayscrollbars/overlayscrollbars.css',
          '/repo/node_modules/overlayscrollbars/overlayscrollbars.css?used',
          'C:\\repo\\node_modules\\overlayscrollbars\\overlayscrollbars.css',
          '/repo/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
          '\0/repo/node_modules/virtua/lib/vue/index.js'
        ]
      })
    ).toEqual([])
  })

  it('react-vendor 与 react-third-party-vendor 正确匹配核心与收窄后的三方包', () => {
    const [coreGroup, thirdPartyGroup] = vendorCodeSplittingGroups({
      framework: 'react',
      thirdParty: [
        '@tanstack/react-router',
        'zustand',
        'react-error-boundary',
        'overlayscrollbars',
        'overlayscrollbars-react'
      ]
    })

    expect(
      collectMismatches(coreGroup!, {
        shouldMatch: [
          '/repo/node_modules/react/index.js',
          '/repo/node_modules/react/jsx-runtime.js',
          '/repo/node_modules/react-dom/client.js',
          'C:\\repo\\node_modules\\react-dom\\cjs\\react-dom-client.production.js'
        ],
        shouldNotMatch: [
          '/repo/node_modules/react-error-boundary/dist/react-error-boundary.esm.js',
          '/repo/node_modules/scheduler/index.js',
          '\0/repo/node_modules/react/index.js'
        ]
      })
    ).toEqual([])

    expect(
      collectMismatches(thirdPartyGroup!, {
        shouldMatch: [
          '/repo/node_modules/@tanstack/react-router/dist/esm/index.js',
          'C:\\repo\\node_modules\\@tanstack\\react-router\\dist\\esm\\index.js',
          '/repo/node_modules/zustand/esm/react.mjs',
          '/repo/node_modules/react-error-boundary/dist/react-error-boundary.esm.js',
          '/repo/node_modules/overlayscrollbars-react/overlayscrollbars-react.esm.js'
        ],
        shouldNotMatch: [
          '/repo/node_modules/@tanstack/react-form/dist/esm/index.js',
          '/repo/node_modules/overlayscrollbars/overlayscrollbars.css',
          '\0/repo/node_modules/zustand/esm/react.mjs'
        ]
      })
    ).toEqual([])
  })

  it('对非法 thirdParty 条目 fail-fast 抛错', () => {
    for (const invalidEntry of ['', ' ', ' virtua', '@vueuse/*', '/virtua', 'virtua/', '@tanstack\\vue-query']) {
      expect(() =>
        vendorCodeSplittingGroups({
          framework: 'vue',
          thirdParty: [invalidEntry]
        })
      ).toThrow(/Invalid vendor package entry/)
    }
  })
})
