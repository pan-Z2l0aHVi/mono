import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite'
import { describe, expect, it, vi } from 'vite-plus/test'

import { resolveGenerateOptionsList } from '../node/generate'
import { MDM_THEME_MODULE_ID, mdToMeta, mdToMetaTheme, resolveArtifactsMode, resolveCheckQuiet } from '../vite'

function unwrapHook<F extends (...args: never[]) => unknown>(hook: F | { handler: F } | undefined, name: string): F {
  if (!hook) throw new Error(`missing ${name} hook`)
  return typeof hook === 'function' ? hook : hook.handler
}

async function callConfigResolved(plugin: Plugin, root: string) {
  await unwrapHook(plugin.configResolved, 'configResolved').call({} as never, fromPartial<ResolvedConfig>({ root }))
}

async function callBuildStart(plugin: Plugin) {
  await unwrapHook(plugin.buildStart, 'buildStart').call({} as never, {} as never)
}

async function callConfigureServer(plugin: Plugin, server: ViteDevServer) {
  await unwrapHook(plugin.configureServer, 'configureServer').call({} as never, server)
}

/*
 * 判定纯函数钉的是行为口径：测试期只判不改（check），dev 与 build 期落盘（write）。语义按
 * 原 `process.env.VITEST` 真值判定钉死——值不解释，空串与缺席都是 write，谁都不是默认写盘。
 */
describe('resolveArtifactsMode', () => {
  it('VITEST 在场判 check，测试期只判不改', () => {
    expect(resolveArtifactsMode({ VITEST: 'true' })).toBe('check')
    expect(resolveArtifactsMode({ VITEST: 'false' })).toBe('check')
    expect(resolveArtifactsMode({ VITEST: '0' })).toBe('check')
  })

  it('VITEST 缺席或空串判 write', () => {
    expect(resolveArtifactsMode({})).toBe('write')
    expect(resolveArtifactsMode({ VITEST: '' })).toBe('write')
  })
})

describe('resolveCheckQuiet', () => {
  it('缺席、空串、0、false 时默认静默，显式开启 MONO_VERBOSE_LOGS 时输出', () => {
    expect(resolveCheckQuiet({})).toBe(true)
    expect(resolveCheckQuiet({ MONO_VERBOSE_LOGS: '' })).toBe(true)
    expect(resolveCheckQuiet({ MONO_VERBOSE_LOGS: '0' })).toBe(true)
    expect(resolveCheckQuiet({ MONO_VERBOSE_LOGS: 'false' })).toBe(true)
    expect(resolveCheckQuiet({ MONO_VERBOSE_LOGS: '1' })).toBe(false)
    expect(resolveCheckQuiet({ MONO_VERBOSE_LOGS: 'true' })).toBe(false)
  })
})

describe('resolveGenerateOptionsList', () => {
  it('单份配置与数组配置都归一化为 ResolvedOptions[]', () => {
    const root = '/tmp/demo-app'
    const single = resolveGenerateOptionsList(root, { input: 'docs/*.md', output: 'src/generated' })
    expect(single).toEqual([
      {
        root,
        input: ['docs/*.md'],
        output: path.resolve(root, 'src/generated'),
        codeblock: {
          moduleLangs: []
        }
      }
    ])

    const multi = resolveGenerateOptionsList(root, [
      { input: 'docs/*.md', output: 'src/generated/docs', codeblock: { moduleLangs: ['vue'] } },
      { input: ['README.md', 'CHANGELOG.md'], output: 'src/generated/meta' }
    ])
    expect(multi).toHaveLength(2)
    expect(multi[0]?.output).toBe(path.resolve(root, 'src/generated/docs'))
    expect(multi[0]?.codeblock.moduleLangs).toEqual(['vue'])
    expect(multi[1]?.input).toEqual(['README.md', 'CHANGELOG.md'])
  })

  it('等价相对路径解析到同一 output 目录时抛错', () => {
    const root = '/tmp/demo-app'
    expect(() =>
      resolveGenerateOptionsList(root, [
        { input: 'docs/*.md', output: 'src/generated' },
        { input: 'README.md', output: './src/generated' }
      ])
    ).toThrow(`md-to-meta: 存在重复的 output 目录：${path.resolve(root, 'src/generated')}`)
  })
})

describe('mdToMeta 数组配置', () => {
  it('buildStart 为数组中每份配置并行生成产物', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'md-to-meta-vite-'))
    vi.stubEnv('VITEST', '')
    try {
      fs.mkdirSync(path.join(tmpRoot, 'docs-a'), { recursive: true })
      fs.mkdirSync(path.join(tmpRoot, 'docs-b'), { recursive: true })
      fs.writeFileSync(path.join(tmpRoot, 'docs-a', 'alpha.md'), '# Alpha\n')
      fs.writeFileSync(path.join(tmpRoot, 'docs-b', 'beta.md'), '# Beta\n')

      const plugin = mdToMeta([
        { input: 'docs-a/*.md', output: 'out/a' },
        { input: 'docs-b/*.md', output: 'out/b' }
      ])
      await callConfigResolved(plugin, tmpRoot)
      await callBuildStart(plugin)

      expect(fs.existsSync(path.join(tmpRoot, 'out/a/alpha.meta.js'))).toBe(true)
      expect(fs.existsSync(path.join(tmpRoot, 'out/b/beta.meta.js'))).toBe(true)
    } finally {
      vi.unstubAllEnvs()
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })

  it('多组配置在 configureServer 中仅注册一组 watcher 监听器并汇总所有 watch 路径', async () => {
    const root = '/tmp/demo-multi'
    const options = Array.from({ length: 12 }, (_, idx) => ({
      input: `./docs-${idx}/*.md`,
      output: `src/generated/out-${idx}`
    }))
    const watcher = Object.assign(new EventEmitter(), {
      add: vi.fn<(paths: string | readonly string[]) => void>()
    })
    const server = fromAny<ViteDevServer, unknown>({
      watcher,
      config: { logger: { error: vi.fn<(msg: string) => void>() } }
    })

    const plugin = mdToMeta(options)
    await callConfigResolved(plugin, root)
    await callConfigureServer(plugin, server)

    expect(watcher.listenerCount('add')).toBe(1)
    expect(watcher.listenerCount('change')).toBe(1)
    expect(watcher.listenerCount('unlink')).toBe(1)
    expect(watcher.add).toHaveBeenCalledTimes(1)
    expect(watcher.add).toHaveBeenCalledWith(options.map((_, idx) => path.resolve(root, `docs-${idx}/*.md`)))
  })
})

describe('mdToMetaTheme', () => {
  it('解析并加载 virtual:mdm-theme.css，按 darkSelector 输出浅色或双主题样式', () => {
    const light = mdToMetaTheme()
    const resolvedId = unwrapHook(light.resolveId, 'resolveId').call(
      {} as never,
      MDM_THEME_MODULE_ID,
      undefined,
      {} as never
    )
    expect(resolvedId).toBe(`\0${MDM_THEME_MODULE_ID}`)
    if (typeof resolvedId !== 'string') throw new Error('expected string module id')
    const lightCss = unwrapHook(light.load, 'load').call({} as never, resolvedId, {} as never)
    expect(lightCss).toContain('.mdm-markdown')
    expect(lightCss).not.toContain('html.dark')

    const dark = mdToMetaTheme({ darkSelector: 'html.dark' })
    const darkCss = unwrapHook(dark.load, 'load').call({} as never, `\0${MDM_THEME_MODULE_ID}`, {} as never)
    expect(darkCss).toContain('html.dark .mdm-code')
  })
})
