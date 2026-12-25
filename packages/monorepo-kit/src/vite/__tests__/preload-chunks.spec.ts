import { fromPartial } from '@total-typescript/shoehorn'
import type { IndexHtmlTransformContext, IndexHtmlTransformResult, ResolvedConfig } from 'vite'
import { describe, expect, it } from 'vite-plus/test'

import { preloadChunksPlugin } from '../preload-chunks'

type Bundle = NonNullable<IndexHtmlTransformContext['bundle']>
type BundleItem = Bundle[string]

function makeChunk(fileName: string): BundleItem {
  return fromPartial<BundleItem>({ type: 'chunk', fileName })
}

function makeAsset(fileName: string): BundleItem {
  return fromPartial<BundleItem>({ type: 'asset', fileName })
}

function invokeTransform(
  options: { patterns: readonly RegExp[]; crossorigin?: boolean },
  input: { base?: string; html?: string; bundle?: Bundle }
): IndexHtmlTransformResult {
  const plugin = preloadChunksPlugin(options)
  if (input.base !== undefined && typeof plugin.configResolved === 'function') {
    void Reflect.apply(plugin.configResolved, undefined, [fromPartial<ResolvedConfig>({ base: input.base })])
  }
  const hook = plugin.transformIndexHtml
  if (!hook || typeof hook === 'function') {
    throw new Error('expected object form transformIndexHtml hook')
  }
  return Reflect.apply(hook.handler, undefined, [
    input.html ?? '<html><head></head></html>',
    fromPartial<IndexHtmlTransformContext>({
      path: '/index.html',
      filename: '/index.html',
      bundle: input.bundle
    })
  ]) as IndexHtmlTransformResult
}

describe('preloadChunksPlugin', () => {
  it('为匹配的 chunk 按字典序注入 modulepreload 并规范化 base', () => {
    const result = invokeTransform(
      { patterns: [/(?:^|\/)main\.0\.zh-CN\.compiled-[^/]+\.js$/] },
      {
        base: '/mono/react-web-ui-demo',
        bundle: {
          'assets/main.0.zh-CN.compiled-b.js': makeChunk('assets/main.0.zh-CN.compiled-b.js'),
          'assets/main.0.zh-CN.compiled-a.js': makeChunk('assets/main.0.zh-CN.compiled-a.js'),
          'assets/main.0.en.compiled-c.js': makeChunk('assets/main.0.en.compiled-c.js'),
          'assets/main.0.zh-CN.compiled-x.js': makeAsset('assets/main.0.zh-CN.compiled-x.js')
        }
      }
    )

    expect(result).toEqual([
      {
        tag: 'link',
        attrs: {
          rel: 'modulepreload',
          crossorigin: true,
          href: '/mono/react-web-ui-demo/assets/main.0.zh-CN.compiled-a.js'
        },
        injectTo: 'head'
      },
      {
        tag: 'link',
        attrs: {
          rel: 'modulepreload',
          crossorigin: true,
          href: '/mono/react-web-ui-demo/assets/main.0.zh-CN.compiled-b.js'
        },
        injectTo: 'head'
      }
    ])
  })

  it('跳过 HTML 中已存在相同 href 的 modulepreload 标签且不被其他标签或 data-href 误判', () => {
    const result = invokeTransform(
      { patterns: [/locale/], crossorigin: false },
      {
        html: [
          '<link href="/assets/locale-existing.js" rel="modulepreload">',
          '<link rel="icon" href="/assets/locale-new.js">',
          '<link rel="modulepreload" data-href="/assets/locale-new.js" href="/assets/other.js">',
          '<a href="/assets/locale-new.js">link</a>'
        ].join('\n'),
        bundle: {
          'assets/locale-existing.js': makeChunk('assets/locale-existing.js'),
          'assets/locale-new.js': makeChunk('assets/locale-new.js')
        }
      }
    )

    expect(result).toEqual([
      {
        tag: 'link',
        attrs: { rel: 'modulepreload', href: '/assets/locale-new.js' },
        injectTo: 'head'
      }
    ])
  })

  it('无 bundle、空 patterns 或无匹配项时返回 undefined', () => {
    expect(invokeTransform({ patterns: [/foo/] }, {})).toBeUndefined()
    expect(
      invokeTransform({ patterns: [] }, { bundle: { 'assets/foo.js': makeChunk('assets/foo.js') } })
    ).toBeUndefined()
    expect(
      invokeTransform({ patterns: [/bar/] }, { bundle: { 'assets/foo.js': makeChunk('assets/foo.js') } })
    ).toBeUndefined()
  })
})
