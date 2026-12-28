import { describe, expect, it } from 'vite-plus/test'

import { createHttp2CodeSplitting, type Http2CodeSplittingGroup } from '../http2-code-splitting'

function makeWebUiGroups(): Http2CodeSplittingGroup[] {
  return [
    { name: 'lit', test: /node_modules\/lit\//, priority: 30, tags: ['$initial'] },
    { name: 'web-ui-icons', test: /packages\/icons\/dist\//, priority: 25, tags: ['$initial'] },
    { name: 'web-ui-shared', test: /packages\/web-ui\/dist\/shared\//, priority: 20, tags: ['$initial'] },
    { name: 'web-ui-components', test: /packages\/web-ui\/dist\/components\//, priority: 15, tags: ['$initial'] }
  ]
}

describe('createHttp2CodeSplitting', () => {
  it('maintains strict acyclic priority order without mutating webUiGroups or setting top-level minSize', () => {
    const inputWebUi = makeWebUiGroups()
    const snapshot = inputWebUi.map(g => ({ ...g }))

    const config = createHttp2CodeSplitting({
      framework: 'react',
      routerPackages: ['@tanstack/react-router'],
      thirdParty: ['@tanstack/react-router', 'zustand', 'overlayscrollbars'],
      webUiGroups: inputWebUi
    })

    // 不修改传入数组对象
    expect(inputWebUi).toEqual(snapshot)
    expect('minSize' in config).toBe(false)

    // 所有分组严格标记 $initial，保证异步路由与 wuchale 语种包隔离
    for (const group of config.groups) {
      expect(group.tags).toEqual(['$initial'])
    }

    const ordered = config.groups.map(g => [g.name, g.priority])
    expect(ordered).toEqual([
      ['react-vendor', 35],
      ['lit', 30],
      ['react-router-vendor', 29],
      ['react-third-party-vendor', 28],
      ['web-ui-icons', 25],
      ['greypan-core', 22],
      ['web-ui-shared', 20],
      ['web-ui-components', 15],
      ['greypan-app-kit', 14]
    ])

    // routerPackages 自动从 thirdParty 去重
    const thirdParty = config.groups.find(g => g.name === 'react-third-party-vendor')!
    const routerVendor = config.groups.find(g => g.name === 'react-router-vendor')!
    expect(routerVendor.test.test('/repo/node_modules/@tanstack/react-router/dist/esm/index.js')).toBe(true)
    expect(thirdParty.test.test('/repo/node_modules/@tanstack/react-router/dist/esm/index.js')).toBe(false)
    expect(thirdParty.test.test('/repo/node_modules/zustand/esm/index.mjs')).toBe(true)

    // 默认关闭 web-ui-components 切分避免 ESM TDZ
    const webUiComponents = config.groups.find(g => g.name === 'web-ui-components')!
    expect(webUiComponents.maxSize).toBeUndefined()
  })

  it('separates greypan-core from greypan-app-kit and supports opt-in componentMaxSize', () => {
    const config = createHttp2CodeSplitting({
      framework: 'vue',
      thirdParty: ['@unhead'],
      webUiGroups: makeWebUiGroups(),
      componentMaxSize: 90_000,
      componentMinSize: 20_000
    })

    const core = config.groups.find(g => g.name === 'greypan-core')!
    const appKit = config.groups.find(g => g.name === 'greypan-app-kit')!
    const components = config.groups.find(g => g.name === 'web-ui-components')!

    expect(core.test.test('/repo/packages/js-kit/dist/index.mjs')).toBe(true)
    expect(core.test.test('/repo/packages/browser-kit/dist/storage.mjs')).toBe(true)
    expect(core.test.test('/repo/packages/doc-demo-kit/dist/index.mjs')).toBe(false)

    expect(appKit.test.test('/repo/packages/doc-demo-kit/dist/index.mjs')).toBe(true)
    expect(appKit.test.test('/repo/packages/route-progress/dist/index.mjs')).toBe(true)
    expect(appKit.test.test('/repo/packages/js-kit/dist/index.mjs')).toBe(false)

    expect(components.maxSize).toBe(90_000)
    expect(components.minSize).toBe(20_000)
  })
  it('validates package names and component size bounds', () => {
    expect(() =>
      createHttp2CodeSplitting({
        framework: 'vue',
        thirdParty: [],
        routerPackages: [''],
        webUiGroups: []
      })
    ).toThrow(/Invalid package name/)

    expect(() =>
      createHttp2CodeSplitting({
        framework: 'vue',
        thirdParty: [],
        greypanCorePackages: ['js-kit*'],
        webUiGroups: []
      })
    ).toThrow(/Invalid package name/)

    expect(() =>
      createHttp2CodeSplitting({
        framework: 'vue',
        thirdParty: [],
        webUiGroups: [],
        componentMaxSize: 10_000,
        componentMinSize: 20_000
      })
    ).toThrow(/must not exceed/)
  })
})
