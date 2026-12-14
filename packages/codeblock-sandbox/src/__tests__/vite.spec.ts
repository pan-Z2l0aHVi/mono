import { renderMetaModule } from '@greypan/md-to-meta/node'
import { fromPartial } from '@total-typescript/shoehorn'
import type { ResolvedConfig, Rollup } from 'vite'
import { describe, expect, it } from 'vite-plus/test'

import codeblockSandbox, { extractSandboxEntriesFromMetaSource, SANDBOX_MANIFEST_ID } from '../vite'

function createResolvedConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return fromPartial<ResolvedConfig>({
    root: '/tmp/fake-project',
    base: '/',
    command: 'build',
    ...overrides
  })
}

describe('extractSandboxEntriesFromMetaSource', () => {
  it('与 md-to-meta renderMetaModule 互测：仅收录 !derived 且带指定标记与 path 的代码块', () => {
    const metaJs = renderMetaModule([
      { label: 'h1', id: 'section-1', content: 'number' },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'sandbox',
        path: './codeblock/111111111111.ts',
        content: '<pre>const a = 1</pre>'
      },
      {
        label: 'codeblock',
        lang: 'js',
        derived: true,
        content: '<pre>const a = 1</pre>'
      },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'no-derive',
        path: './codeblock/222222222222.ts',
        content: '<pre>type T = number</pre>'
      },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'sandbox no-derive',
        path: './codeblock/333333333333.ts',
        content: '<pre>const b = 2</pre>'
      },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'live',
        path: './codeblock/444444444444.ts',
        content: '<pre>const c = 3</pre>'
      }
    ])

    expect(extractSandboxEntriesFromMetaSource(metaJs, 'js-kit', 'src/generated/js-kit')).toEqual([
      { id: 'js-kit/111111111111', importPath: '/src/generated/js-kit/codeblock/111111111111.ts' },
      { id: 'js-kit/333333333333', importPath: '/src/generated/js-kit/codeblock/333333333333.ts' }
    ])

    expect(extractSandboxEntriesFromMetaSource(metaJs, 'js-kit', 'src/generated/js-kit', 'live')).toEqual([
      { id: 'js-kit/444444444444', importPath: '/src/generated/js-kit/codeblock/444444444444.ts' }
    ])
  })
})

describe('codeblockSandbox', () => {
  it('支持自定义 entries 提供器与自定义 clientEntry（不依赖 md-to-meta）', async () => {
    const plugin = codeblockSandbox({
      entries: async ({ command }) => [
        { id: 'b-demo', importPath: 'src/demos/b.ts' },
        { id: 'a-demo', importPath: `/src/demos/${command}.ts` }
      ],
      clientEntry: '/src/sandbox-client.ts'
    })

    const configResolved = plugin.configResolved as (config: ResolvedConfig) => void
    const resolveId = plugin.resolveId as (id: string) => string | null
    const load = plugin.load as (id: string) => Promise<string | null>

    configResolved(createResolvedConfig({ command: 'build' }))

    const manifestId = resolveId(SANDBOX_MANIFEST_ID)!
    const manifestSource = await load(manifestId)
    expect(manifestSource).toBe(
      [
        'export default {',
        '  "a-demo": () => import("/src/demos/build.ts"),',
        '  "b-demo": () => import("/src/demos/b.ts")',
        '}',
        ''
      ].join('\n')
    )

    const entryId = resolveId('virtual:codeblock-sandbox/entry')!
    const entrySource = await load(entryId)
    expect(entrySource).toBe('import "/src/sandbox-client.ts"\n')
  })

  it('在 configResolved 后正确规范化相对/绝对/裸包名/virtual/越界 clientEntry', async () => {
    const cases: Array<{ input: string; command: 'build' | 'serve'; expected: string }> = [
      { input: './src/sandbox-client.ts', command: 'build', expected: 'import "/src/sandbox-client.ts"\n' },
      { input: '/tmp/fake-project/src/client.ts', command: 'serve', expected: 'import "/src/client.ts"\n' },
      { input: '../shared/client.ts', command: 'serve', expected: 'import "/@fs/tmp/shared/client.ts"\n' },
      { input: '@my/pkg/client', command: 'build', expected: 'import "@my/pkg/client"\n' },
      { input: 'virtual:custom-client', command: 'build', expected: 'import "virtual:custom-client"\n' }
    ]

    for (const c of cases) {
      const plugin = codeblockSandbox({ clientEntry: c.input })
      const configResolved = plugin.configResolved as (config: ResolvedConfig) => void
      const resolveId = plugin.resolveId as (id: string) => string | null
      const load = plugin.load as (id: string) => Promise<string | null>
      configResolved(createResolvedConfig({ command: c.command }))
      const entryId = resolveId('virtual:codeblock-sandbox/entry')!
      expect(await load(entryId)).toBe(c.expected)
    }
  })

  it('在嵌套 sandboxHtmlFile 下生成正确的相对 script/css 路径与自定义 head', () => {
    const plugin = codeblockSandbox({
      sandboxHtmlFile: '/sandbox/frame.html',
      title: 'My Sandbox',
      lang: 'zh-CN',
      head: '    <meta name="robots" content="noindex" />'
    })

    const configResolved = plugin.configResolved as (config: ResolvedConfig) => void
    configResolved(createResolvedConfig({ command: 'build' }))

    const emitted: Array<Record<string, unknown>> = []
    const buildStartHook = plugin.buildStart as { handler: (this: unknown) => void }
    buildStartHook.handler.call({
      emitFile: (file: Record<string, unknown>) => {
        emitted.push(file)
        return 'chunk-ref-1'
      }
    })

    const bundle: Rollup.OutputBundle = {
      'assets/codeblock-sandbox.js': fromPartial<Rollup.OutputChunk>({
        type: 'chunk',
        fileName: 'assets/codeblock-sandbox.js',
        imports: [],
        viteMetadata: { importedCss: new Set(['assets/codeblock-sandbox.css']) }
      })
    }

    const generateBundle = plugin.generateBundle as (
      this: unknown,
      options: unknown,
      bundle: Rollup.OutputBundle
    ) => void
    generateBundle.call(
      {
        getFileName: () => 'assets/codeblock-sandbox.js',
        emitFile: (file: Record<string, unknown>) => {
          emitted.push(file)
          return 'html-ref-1'
        }
      },
      {},
      bundle
    )

    const htmlAsset = emitted.find(item => item.type === 'asset')
    expect(htmlAsset?.fileName).toBe('sandbox/frame.html')
    const source = String(htmlAsset?.source)
    expect(source).toContain('<html lang="zh-CN">')
    expect(source).toContain('<title>My Sandbox</title>')
    expect(source).toContain('<meta name="robots" content="noindex" />')
    expect(source).toContain('<link rel="stylesheet" href="../assets/codeblock-sandbox.css" />')
    expect(source).toContain('<script type="module" src="../assets/codeblock-sandbox.js"></script>')
    expect(source).toContain('<web-ui-theme id="codeblock-sandbox-theme" appearance="light" no-reveal>')
    expect(source).toContain('<div id="codeblock-sandbox-root"></div>')
    expect(source).toContain("new URLSearchParams(window.location.search).get('theme') === 'dark'")
  })
})
