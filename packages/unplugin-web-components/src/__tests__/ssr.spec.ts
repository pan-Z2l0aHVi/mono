import { fromAny } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import { factory, type UnpluginWebComponentsOptions } from '../factory'
import vitePlugin from '../vite'

type ViteTransformHook = (
  this: { environment?: { config?: { consumer?: string } } },
  code: string,
  id: string,
  options?: { ssr?: boolean }
) => { code: string } | undefined | Promise<{ code: string } | undefined>

function getViteTransform(options: Partial<UnpluginWebComponentsOptions> = {}) {
  const plugin = vitePlugin({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', ...options })
  const resolved = Array.isArray(plugin) ? plugin[0] : plugin
  return fromAny<ViteTransformHook, unknown>(resolved.transform)
}

describe('unplugin-web-components SSR 选项行为', () => {
  const sampleReact = 'const App = () => <WebUiButton />'
  const sampleId = '/src/App.tsx'

  it('默认 ssr: true 在 Vite 6 server 环境与 Vite 5 options.ssr 下保持注入（非 Breaking）', async () => {
    const transform = getViteTransform()

    const vite6Result = await transform.call({ environment: { config: { consumer: 'server' } } }, sampleReact, sampleId)
    const vite5Result = await transform.call({}, sampleReact, sampleId, { ssr: true })

    expect(vite6Result?.code).toContain(`import { WebUiButton } from '@greypan/web-ui/components/button'`)
    expect(vite5Result?.code).toContain(`import { WebUiButton } from '@greypan/web-ui/components/button'`)
  })

  it('ssr: false 在 Vite 6 server 环境与 Vite 5 options.ssr 下跳过注入，客户端构建仍正常注入', async () => {
    const transform = getViteTransform({ ssr: false })

    const vite6Server = await transform.call({ environment: { config: { consumer: 'server' } } }, sampleReact, sampleId)
    const vite5Server = await transform.call({}, sampleReact, sampleId, { ssr: true })
    const vite6Client = await transform.call({ environment: { config: { consumer: 'client' } } }, sampleReact, sampleId)
    const vite5Client = await transform.call({}, sampleReact, sampleId, { ssr: false })

    expect(vite6Server).toBeUndefined()
    expect(vite5Server).toBeUndefined()
    expect(vite6Client?.code).toContain(`import { WebUiButton } from '@greypan/web-ui/components/button'`)
    expect(vite5Client?.code).toContain(`import { WebUiButton } from '@greypan/web-ui/components/button'`)
  })

  it.each([
    { name: 'node', target: 'node' },
    { name: 'async-node', target: 'async-node' },
    { name: 'versioned node18.12', target: 'node18.12' },
    { name: 'array with node20', target: ['node20', 'es2020'] }
  ])('Webpack ssr: false 在纯 Node target=$name 下跳过注入', ({ target }) => {
    const unpluginOpts = factory({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', ssr: false })
    const webpackHook = fromAny<(compiler: { options?: { target?: unknown } }) => void, unknown>(unpluginOpts.webpack)
    const transform = fromAny<(code: string, id: string) => { code: string } | undefined, unknown>(
      unpluginOpts.transform
    )

    webpackHook({ options: { target } })
    const result = transform.call({}, sampleReact, sampleId)

    expect(result).toBeUndefined()
  })

  it.each([
    { name: 'web', target: 'web' },
    { name: 'target: false', target: false },
    { name: 'node-webkit (含 DOM)', target: 'node-webkit' }
  ])('Webpack ssr: false 在非纯 Node target=$name 下仍保持注入', ({ target }) => {
    const unpluginOpts = factory({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', ssr: false })
    const webpackHook = fromAny<(compiler: { options?: { target?: unknown } }) => void, unknown>(unpluginOpts.webpack)
    const transform = fromAny<(code: string, id: string) => { code: string } | undefined, unknown>(
      unpluginOpts.transform
    )

    webpackHook({ options: { target } })
    const result = transform.call({}, sampleReact, sampleId)

    expect(result?.code).toContain(`import { WebUiButton } from '@greypan/web-ui/components/button'`)
  })

  it('Webpack 默认 ssr: true 在 target="node" 下仍保持注入', () => {
    const unpluginOpts = factory({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui' })
    const webpackHook = fromAny<(compiler: { options?: { target?: unknown } }) => void, unknown>(unpluginOpts.webpack)
    const transform = fromAny<(code: string, id: string) => { code: string } | undefined, unknown>(
      unpluginOpts.transform
    )

    webpackHook({ options: { target: 'node' } })
    const result = transform.call({}, sampleReact, sampleId)

    expect(result?.code).toContain(`import { WebUiButton } from '@greypan/web-ui/components/button'`)
  })
})
