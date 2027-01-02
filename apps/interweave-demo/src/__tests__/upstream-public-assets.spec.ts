import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  demoUpstreamPublicAssetsPlugin,
  resolveDigitFontCssUrl,
  rewriteDigitFontCssUrls
} from '../upstream-public-assets'

function invokeHook<T extends (...args: never[]) => unknown>(hook: T | { handler: T } | undefined): T {
  if (!hook) {
    throw new Error('Expected plugin hook to be defined')
  }
  return typeof hook === 'function' ? hook : hook.handler
}

describe('resolveDigitFontCssUrl & rewriteDigitFontCssUrls', () => {
  it('rewrites unquoted and quoted font URLs for absolute, root, and trailing-slash-omitted bases', () => {
    const lightningCss =
      '@font-face{font-family:Interweave Digits;src:url(/fonts/interweave-digits.woff2)format("woff2")}'
    const quotedCss = "src: url('/fonts/interweave-digits.woff2') format('woff2');"

    expect(rewriteDigitFontCssUrls(lightningCss, '/mono/interweave-demo/', 'assets/index-abc.css')).toContain(
      'url(/mono/interweave-demo/fonts/interweave-digits.woff2)'
    )
    expect(rewriteDigitFontCssUrls(lightningCss, '/mono/interweave-demo', 'assets/index-abc.css')).toContain(
      'url(/mono/interweave-demo/fonts/interweave-digits.woff2)'
    )
    expect(rewriteDigitFontCssUrls(quotedCss, '/', 'assets/index-abc.css')).toBe(
      "src: url('/fonts/interweave-digits.woff2') format('woff2');"
    )
  })

  it('computes relative font URLs based on CSS file depth for relative base', () => {
    expect(resolveDigitFontCssUrl('./', 'assets/index-abc.css')).toBe('../fonts/interweave-digits.woff2')
    expect(resolveDigitFontCssUrl('./', 'assets/nested/chunk.css')).toBe('../../fonts/interweave-digits.woff2')
    expect(resolveDigitFontCssUrl('./', 'style.css')).toBe('./fonts/interweave-digits.woff2')
    expect(resolveDigitFontCssUrl('', 'assets/index-abc.css')).toBe('../fonts/interweave-digits.woff2')
  })
})

describe('demoUpstreamPublicAssetsPlugin', () => {
  const tempDirs: string[] = []

  function createFixturePublicDir(): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'interweave-demo-assets-'))
    tempDirs.push(dir)
    mkdirSync(path.join(dir, 'fonts'), { recursive: true })
    mkdirSync(path.join(dir, 'licenses'), { recursive: true })
    writeFileSync(path.join(dir, 'fonts/interweave-digits.woff2'), Buffer.from('wOF2-mock-font'))
    writeFileSync(path.join(dir, 'licenses/GeistMono-OFL.txt'), 'SIL Open Font License')
    return dir
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rewrites CSS in transform pre-hook during absolute-base builds so asset content hashes update', async () => {
    const fixtureDir = createFixturePublicDir()
    const plugin = demoUpstreamPublicAssetsPlugin({ upstreamPublicDir: fixtureDir })
    expect(plugin.transform).toMatchObject({ order: 'pre' })
    expect(plugin.generateBundle).toMatchObject({ order: 'post' })
    const configResolved = invokeHook(plugin.configResolved)
    const transform = invokeHook(plugin.transform)

    const cssSource = "@font-face { src: url('/fonts/interweave-digits.woff2') format('woff2'); }"

    await configResolved.call({} as never, { base: '/mono/interweave-demo/', command: 'build' } as never)
    expect(await transform.call({} as never, cssSource, '/repo/global.css?direct', undefined as never)).toEqual({
      code: "@font-face { src: url('/mono/interweave-demo/fonts/interweave-digits.woff2') format('woff2'); }",
      map: null
    })
    expect(await transform.call({} as never, cssSource, '/repo/main.ts', undefined as never)).toBeNull()

    await configResolved.call({} as never, { base: './', command: 'build' } as never)
    expect(await transform.call({} as never, cssSource, '/repo/global.css', undefined as never)).toBeNull()

    await configResolved.call({} as never, { base: '/mono/interweave-demo/', command: 'serve' } as never)
    expect(await transform.call({} as never, cssSource, '/repo/global.css', undefined as never)).toBeNull()
  })

  it('emits upstream font and license assets and rewrites both string and Uint8Array CSS sources', async () => {
    const fixtureDir = createFixturePublicDir()
    const plugin = demoUpstreamPublicAssetsPlugin({ upstreamPublicDir: fixtureDir })

    const configResolved = invokeHook(plugin.configResolved)
    await configResolved.call({} as never, { base: '/mono/interweave-demo/', command: 'build' } as never)

    const emitted: Array<{ fileName: string; source: unknown }> = []
    const bundle: Record<string, { type: 'asset'; fileName: string; source: string | Uint8Array }> = {
      'assets/str.css': {
        type: 'asset',
        fileName: 'assets/str.css',
        source: '@font-face{src:url(/fonts/interweave-digits.woff2)format("woff2")}'
      },
      'assets/bin.css': {
        type: 'asset',
        fileName: 'assets/bin.css',
        source: new TextEncoder().encode('@font-face{src:url("/fonts/interweave-digits.woff2")format("woff2")}')
      }
    }

    const generateBundle = invokeHook(plugin.generateBundle)
    await generateBundle.call(
      {
        emitFile(file: { fileName: string; source: unknown }) {
          emitted.push(file)
        }
      } as never,
      {} as never,
      bundle as never,
      false as never
    )

    expect(emitted.map(item => item.fileName)).toEqual(['fonts/interweave-digits.woff2', 'licenses/GeistMono-OFL.txt'])
    expect(bundle['assets/str.css'].source).toBe(
      '@font-face{src:url(/mono/interweave-demo/fonts/interweave-digits.woff2)format("woff2")}'
    )
    expect(bundle['assets/bin.css'].source).toBe(
      '@font-face{src:url("/mono/interweave-demo/fonts/interweave-digits.woff2")format("woff2")}'
    )
  })

  it('serves GET and HEAD requests with query strings stripped under relative base in dev server', async () => {
    const fixtureDir = createFixturePublicDir()
    const plugin = demoUpstreamPublicAssetsPlugin({ upstreamPublicDir: fixtureDir })

    const configResolved = invokeHook(plugin.configResolved)
    await configResolved.call({} as never, { base: './', command: 'serve' } as never)

    type Middleware = (
      req: { method?: string; url?: string },
      res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: Buffer) => void },
      next: () => void
    ) => void
    let middleware: Middleware | undefined
    const configureServer = invokeHook(plugin.configureServer)
    await configureServer.call(
      {} as never,
      {
        middlewares: {
          use(fn: Middleware) {
            middleware = fn
          }
        }
      } as never
    )
    expect(middleware).toBeDefined()

    const headers = new Map<string, string>()
    let endedBody: Buffer | undefined
    const resGet = {
      statusCode: 0,
      setHeader(k: string, v: string) {
        headers.set(k, v)
      },
      end(body?: Buffer) {
        endedBody = body
      }
    }
    const nextGet = vi.fn<() => void>()
    middleware!({ method: 'GET', url: '/fonts/interweave-digits.woff2?v=1' }, resGet, nextGet)
    expect(nextGet).not.toHaveBeenCalled()
    expect(resGet.statusCode).toBe(200)
    expect(headers.get('Content-Type')).toBe('font/woff2')
    expect(endedBody?.toString('utf8')).toBe('wOF2-mock-font')

    let headBody: Buffer | undefined = Buffer.from('sentinel')
    const resHead = {
      statusCode: 0,
      setHeader: vi.fn<(k: string, v: string) => void>(),
      end(body?: Buffer) {
        headBody = body
      }
    }
    const nextHead = vi.fn<() => void>()
    middleware!({ method: 'HEAD', url: '/licenses/GeistMono-OFL.txt?t=2' }, resHead, nextHead)
    expect(nextHead).not.toHaveBeenCalled()
    expect(resHead.statusCode).toBe(200)
    expect(headBody).toBeUndefined()

    const nextPost = vi.fn<() => void>()
    middleware!({ method: 'POST', url: '/fonts/interweave-digits.woff2' }, resHead, nextPost)
    expect(nextPost).toHaveBeenCalledOnce()
  })
})
