import fs from 'node:fs'
import path from 'node:path'

import { hasSandboxFlag, resolveSandboxId } from '@greypan/codeblock-sandbox'
import { runExampleDocsContractTests, runNavCorpusContractTests } from '@greypan/doc-demo-kit/testing'
import type { MetaNode } from '@greypan/md-to-meta'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vite-plus/test'
import { routes } from 'vue-router/auto-routes'

import MetaComp from '../components/example-doc/components/meta/index.vue'
import { loadMeta, resolveDocSandboxNamespace } from '../i18n/examples'
import { DEV_KIT_PKGS, getNavSectionsFromRoutes } from '../router/meta'

const navSections = getNavSectionsFromRoutes(routes)

const jsKitDocsDir = path.resolve(import.meta.dirname, '../../../../packages/js-kit/docs')
const browserKitDocsDir = path.resolve(import.meta.dirname, '../../../../packages/browser-kit/docs')
const depsReloadDocsDir = path.resolve(import.meta.dirname, '../../../../packages/deps-reload/docs')
const unpluginWebComponentsDocsDir = path.resolve(
  import.meta.dirname,
  '../../../../packages/unplugin-web-components/docs'
)
const codeblockSandboxDocsDir = path.resolve(import.meta.dirname, '../../../../packages/codeblock-sandbox/docs')

runExampleDocsContractTests({
  loadMeta: (locale, name) => loadMeta(locale, `js-kit/${name}`),
  docsDir: jsKitDocsDir,
  generatedDir: path.resolve(import.meta.dirname, '../generated/js-kit'),
  execLanguage: null
})

runExampleDocsContractTests({
  loadMeta: (locale, name) => loadMeta(locale, `browser-kit/${name}`),
  docsDir: browserKitDocsDir,
  generatedDir: path.resolve(import.meta.dirname, '../generated/browser-kit'),
  execLanguage: null
})

runExampleDocsContractTests({
  loadMeta: (locale, name) => loadMeta(locale, `deps-reload/${name}`),
  docsDir: depsReloadDocsDir,
  generatedDir: path.resolve(import.meta.dirname, '../generated/deps-reload'),
  execLanguage: null
})

runExampleDocsContractTests({
  loadMeta: (locale, name) => loadMeta(locale, `unplugin-web-components/${name}`),
  docsDir: unpluginWebComponentsDocsDir,
  generatedDir: path.resolve(import.meta.dirname, '../generated/unplugin-web-components'),
  execLanguage: null
})

runExampleDocsContractTests({
  loadMeta: (locale, name) => loadMeta(locale, `codeblock-sandbox/${name}`),
  docsDir: codeblockSandboxDocsDir,
  generatedDir: path.resolve(import.meta.dirname, '../generated/codeblock-sandbox'),
  execLanguage: null
})

runNavCorpusContractTests({
  docsDir: jsKitDocsDir,
  sections: [navSections['js-kit']],
  basenameOf: item => item.path.split('/').at(-1)!
})

runNavCorpusContractTests({
  docsDir: browserKitDocsDir,
  sections: [navSections['browser-kit']],
  basenameOf: item => item.path.split('/').at(-1)!
})

runNavCorpusContractTests({
  docsDir: depsReloadDocsDir,
  sections: [navSections['deps-reload']],
  basenameOf: item => item.path.split('/').at(-1)!
})

runNavCorpusContractTests({
  docsDir: unpluginWebComponentsDocsDir,
  sections: [navSections['unplugin-web-components']],
  basenameOf: item => item.path.split('/').at(-1)!
})

runNavCorpusContractTests({
  docsDir: codeblockSandboxDocsDir,
  sections: [navSections['codeblock-sandbox']],
  basenameOf: item => item.path.split('/').at(-1)!
})

describe('通用 meta 渲染', () => {
  it('链接图片渲染为可点击的 img', () => {
    const wrapper = mount(MetaComp, {
      props: {
        nodes: [{ label: 'img', src: './shot.png', alt: '截图', href: 'https://example.com/demo' }] as MetaNode[]
      }
    })
    const link = wrapper.find('a[href="https://example.com/demo"]')
    expect(link.exists()).toBe(true)
    expect(link.find('img').attributes('src')).toBe('./shot.png')
    expect(link.find('img').attributes('alt')).toBe('截图')
  })
})

describe('中英文 sandbox 围栏对齐契约', () => {
  it('每个中英文模块文档中的 sandbox 围栏数量一致', async () => {
    const allModules = DEV_KIT_PKGS.flatMap(pkg =>
      navSections[pkg].items.map(item => ({ pkg, slug: item.path.split('/').at(-1)! }))
    )

    let sandboxCount = 0
    for (const { pkg, slug } of allModules) {
      const key = `${pkg}/${slug}`
      const [enNodes, zhNodes] = await Promise.all([loadMeta('en', key), loadMeta('zh-CN', key)])
      const enSandbox = enNodes.filter(n => n.label === 'codeblock' && !n.derived && hasSandboxFlag(n.meta))
      const zhSandbox = zhNodes.filter(n => n.label === 'codeblock' && !n.derived && hasSandboxFlag(n.meta))

      expect(zhSandbox.length, `${key} 中英文 sandbox 围栏数量必须一致`).toBe(enSandbox.length)
      sandboxCount += enSandbox.length
    }

    expect(sandboxCount).toBeGreaterThan(0)
  })

  it('沙箱命名空间与 src/generated 嵌套输出目录口径一致（扁平模块 / README / CHANGELOG）', () => {
    expect(resolveDocSandboxNamespace('js-kit/plugin-system')).toBe('js-kit')
    expect(resolveDocSandboxNamespace('js-kit/README')).toBe('readme/js-kit')
    expect(resolveDocSandboxNamespace('browser-kit/CHANGELOG')).toBe('changelog/browser-kit')
    expect(resolveSandboxId(resolveDocSandboxNamespace('js-kit/README'), './codeblock/demo-abc.ts')).toBe(
      'readme/js-kit/demo-abc'
    )
  })
})

describe('file-based 路由非叶子目录契约', () => {
  it('src/pages 下除 [...all] 外的每个路由目录都提供 index.vue，避免访问非叶子路径落入 404', () => {
    const pagesDir = path.resolve(import.meta.dirname, '../pages')
    const missing: string[] = []

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        if (entry.name.startsWith('[...') || entry.name.startsWith('-') || entry.name === '__tests__') continue
        const full = path.join(dir, entry.name)
        if (!fs.existsSync(path.join(full, 'index.vue'))) {
          missing.push(path.relative(pagesDir, full))
        }
        walk(full)
      }
    }

    expect(fs.existsSync(path.join(pagesDir, 'index.vue')), '缺少根路由 pages/index.vue').toBe(true)
    walk(pagesDir)
    expect(missing).toEqual([])
  })
})

describe('docs frontmatter 与扩展名文档契约', () => {
  it('js-kit/plugin-system 与 browser-kit 文档不含 YAML frontmatter', () => {
    const targets = [
      path.join(jsKitDocsDir, 'plugin-system.md'),
      path.join(jsKitDocsDir, 'plugin-system.CN.md'),
      ...['dom', 'env', 'file', 'history-nav', 'section-hash', 'storage', 'tracker'].flatMap(name => [
        path.join(browserKitDocsDir, `${name}.md`),
        path.join(browserKitDocsDir, `${name}.CN.md`)
      ])
    ]

    for (const file of targets) {
      const content = fs.readFileSync(file, 'utf8')
      expect(content.startsWith('---\n'), `${file} 不应包含 YAML frontmatter`).toBe(false)
      expect(content.trimStart().startsWith('# '), `${file} 应以一级标题开头`).toBe(true)
    }
  })
})
