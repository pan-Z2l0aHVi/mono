import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  iconsSubpathPlugin,
  rewriteIconsToVirtualModules,
  VIRTUAL_ICON_PREFIX,
  withoutIconOptimizeDeps
} from '../icons-subpath'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix = 'icons-subpath-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeTempSetsDir(files: Record<string, string>): string {
  const dir = makeTempDir()
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content, 'utf8')
  }
  return dir
}

describe('withoutIconOptimizeDeps', () => {
  it('精确剔除 @greypan/icons 与 @greypan/icons/* 并保留其他依赖及相似前缀包', () => {
    const input = [
      '@greypan/web-ui > @greypan/icons/iconmind',
      '@greypan/web-ui > @greypan/icons/lucide',
      '@greypan/web-ui > @greypan/icons',
      '@greypan/icons/fluent',
      '@greypan/web-ui > @greypan/icons-extra/foo',
      '@greypan/web-ui > lit',
      '@greypan/web-ui > @lit/context',
      'virtua/vue'
    ]
    expect(withoutIconOptimizeDeps(input)).toEqual([
      '@greypan/web-ui > @greypan/icons-extra/foo',
      '@greypan/web-ui > lit',
      '@greypan/web-ui > @lit/context',
      'virtua/vue'
    ])
  })
})

describe('rewriteIconsToVirtualModules', () => {
  const prefixes = [
    { set: 'radix-icons', prefix: 'radixIcons' },
    { set: 'uix-sharp', prefix: 'uixSharp' },
    { set: 'lucide', prefix: 'lucide' },
    { set: 'uix', prefix: 'uix' }
  ]

  it('将根入口与子路径命名导入改写为单图标虚拟模块并保留别名', () => {
    const bare = `import { lucideSearch, radixIconsReset as resetIcon, lucideCheck } from '@greypan/icons'`
    expect(rewriteIconsToVirtualModules(bare, null, prefixes, new Map())).toBe(
      [
        `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
        `import { radixIconsReset as resetIcon } from '${VIRTUAL_ICON_PREFIX}radix-icons/radixIconsReset'`,
        `import { lucideCheck } from '${VIRTUAL_ICON_PREFIX}lucide/lucideCheck'`
      ].join('\n')
    )

    const subpath = `import { fluentFolder24Filled, fluentMusicNoteOff220Regular as noteOff } from '@greypan/icons/fluent'`
    expect(rewriteIconsToVirtualModules(subpath, null, prefixes, new Map())).toBe(
      [
        `import { fluentFolder24Filled } from '${VIRTUAL_ICON_PREFIX}fluent/fluentFolder24Filled'`,
        `import { fluentMusicNoteOff220Regular as noteOff } from '${VIRTUAL_ICON_PREFIX}fluent/fluentMusicNoteOff220Regular'`
      ].join('\n')
    )
  })

  it('重叠前缀（uix vs uix-sharp）通过 .d.ts 精确归属不误判 uixSharpPain', () => {
    const setsDir = makeTempSetsDir({
      'uix.d.ts': 'export declare const uixSharpPain: IconifyIcon;\n',
      'uix-sharp.d.ts': 'export declare const uixSharpHome: IconifyIcon;\n'
    })
    const input = `import { uixSharpPain, uixSharpHome } from '@greypan/icons'`
    expect(rewriteIconsToVirtualModules(input, setsDir, prefixes, new Map())).toBe(
      [
        `import { uixSharpPain } from '${VIRTUAL_ICON_PREFIX}uix/uixSharpPain'`,
        `import { uixSharpHome } from '${VIRTUAL_ICON_PREFIX}uix-sharp/uixSharpHome'`
      ].join('\n')
    )
  })

  it('保留 inline type 与 type\n specifier，同时不误判 import { type as x }', () => {
    const inlineType = `import {\n  type Foo,\n  type\n  Bar,\n  lucideSearch\n} from '@greypan/icons/lucide'`
    expect(rewriteIconsToVirtualModules(inlineType, null, prefixes, new Map())).toBe(
      [
        `import { type Foo, type\n  Bar } from '@greypan/icons/lucide'`,
        `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`
      ].join('\n')
    )

    const typeAsAlias = `import { type as iconType } from '@greypan/icons/lucide'`
    expect(rewriteIconsToVirtualModules(typeAsAlias, null, prefixes, new Map())).toBe(
      `import { type as iconType } from '${VIRTUAL_ICON_PREFIX}lucide/type'`
    )
  })

  it('跳过 import type、import * as、注释内导入、成员访问与含注释或非法标识符的导入体', () => {
    expect(
      rewriteIconsToVirtualModules(`import type { IconifyIcon } from '@greypan/icons'`, null, prefixes, new Map())
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(`import * as icons from '@greypan/icons/lucide'`, null, prefixes, new Map())
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(`// import { lucideSearch } from '@greypan/icons/lucide'`, null, prefixes, new Map())
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(
        `import { /* note */ lucideSearch } from '@greypan/icons/lucide'`,
        null,
        prefixes,
        new Map()
      )
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(
        `import { // note\nlucideSearch } from '@greypan/icons/lucide'`,
        null,
        prefixes,
        new Map()
      )
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(`import { lucide-bad } from '@greypan/icons/lucide'`, null, prefixes, new Map())
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(
        `foo.import { lucideSearch } from '@greypan/icons/lucide'`,
        null,
        prefixes,
        new Map()
      )
    ).toBeNull()
  })

  it('根入口存在无法归属的图标时触发 onUnresolved 回调并保留原导入', () => {
    const unresolved: string[] = []
    const input = `import { unknownBrandIcon, lucideSearch } from '@greypan/icons'`
    const output = rewriteIconsToVirtualModules(input, null, prefixes, new Map(), name => unresolved.push(name))
    expect(unresolved).toEqual(['unknownBrandIcon'])
    expect(output).toBe(
      [
        `import { unknownBrandIcon } from '@greypan/icons'`,
        `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`
      ].join('\n')
    )
  })
})

describe('iconsSubpathPlugin', () => {
  it('完成 resolveId / load 单图标加载并返回空 mappings，同时校验非法 ID 与缺失导出', () => {
    const consumerRoot = makeTempDir('icons-subpath-consumer-')
    fs.writeFileSync(path.join(consumerRoot, 'package.json'), JSON.stringify({ name: 'fixture-consumer' }))

    const iconsPkgDir = path.join(consumerRoot, 'node_modules', '@greypan', 'icons')
    const setsDir = path.join(iconsPkgDir, 'dist', 'sets')
    fs.mkdirSync(setsDir, { recursive: true })
    fs.writeFileSync(path.join(iconsPkgDir, 'package.json'), JSON.stringify({ name: '@greypan/icons' }))
    fs.writeFileSync(
      path.join(setsDir, 'lucide.js'),
      [
        'export const lucideSearch = {"body":"<path/>","width":24,"height":24}',
        'export const lucideCheck = {"body":"<rect/>","width":24,"height":24}',
        ''
      ].join('\n')
    )

    const plugin = iconsSubpathPlugin()
    plugin.configResolved({ root: consumerRoot })

    const resolved = plugin.resolveId(`${VIRTUAL_ICON_PREFIX}lucide/lucideSearch?t=123`)
    expect(resolved).toBe('\0greypan-icon:lucide:lucideSearch')
    expect(plugin.resolveId('./local.ts')).toBeNull()
    expect(() => plugin.resolveId(`${VIRTUAL_ICON_PREFIX}../evil/x`)).toThrow(/Invalid virtual icon/)

    const loaded = plugin.load(`${resolved}?v=456`)
    expect(loaded).toEqual({
      code: 'export const lucideSearch = {"body":"<path/>","width":24,"height":24}\n',
      map: { mappings: '' }
    })
    expect(() => plugin.load('\0greypan-icon:lucide:nonExistent')).toThrow(/not found in icon set "lucide"/)
  })

  it('跳过非脚本 query（?raw/?url/?worker/?sharedworker）、第三方 node_modules 及自身 dist，放行 pnpm @greypan 包', () => {
    const consumerRoot = makeTempDir('icons-subpath-filter-')
    const setsDir = makeTempSetsDir({ 'lucide.js': 'export const lucideSearch = {}\n' })
    const plugin = iconsSubpathPlugin({ setsDir })
    plugin.configResolved({ root: consumerRoot })

    const input = `import { lucideSearch } from '@greypan/icons/lucide'`

    expect(plugin.transform(input, `${consumerRoot}/src/a.ts?raw`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/a.ts?raw&v=1`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/a.ts?raw#top`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/a.ts?url&no-inline`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/a.ts?worker&inline`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/a.ts?sharedworker`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/node_modules/some-lib/index.js`)).toBeNull()
    expect(plugin.transform(input, `/repo/packages/icons/dist/index.js`)).toBeNull()
    expect(plugin.transform(input, `/repo/packages/monorepo-kit/dist/vite/icons-subpath.js`)).toBeNull()
    expect(plugin.transform(input, path.join(setsDir, 'lucide.js'))).toBeNull()

    // pnpm 虚拟 store 下的 @greypan/web-ui 应被改写，而 @greypan/icons 不应被改写
    expect(
      plugin.transform(
        input,
        '/repo/node_modules/.pnpm/@greypan+web-ui@18.0.0/node_modules/@greypan/web-ui/dist/components/button/index.js'
      )
    ).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    expect(
      plugin.transform(input, '/repo/node_modules/.pnpm/@greypan+icons@0.1.0/node_modules/@greypan/icons/dist/index.js')
    ).toBeNull()
  })

  it('在软链 realpath 场景下 hotUpdate 刷新缓存、失效 moduleGraph 并返回失效模块列表', () => {
    const baseDir = makeTempDir('icons-subpath-hot-')
    const realPkgDir = path.join(baseDir, 'packages', 'icons')
    const realSetsDir = path.join(realPkgDir, 'dist', 'sets')
    fs.mkdirSync(realSetsDir, { recursive: true })
    fs.writeFileSync(path.join(realPkgDir, 'package.json'), JSON.stringify({ name: '@greypan/icons' }))
    const realLucideFile = path.join(realSetsDir, 'lucide.js')
    fs.writeFileSync(realLucideFile, 'export const lucideSearch = {"body":"<old/>","width":24,"height":24}\n')

    const appDir = path.join(baseDir, 'apps', 'demo')
    fs.mkdirSync(path.join(appDir, 'node_modules', '@greypan'), { recursive: true })
    fs.symlinkSync(realPkgDir, path.join(appDir, 'node_modules', '@greypan', 'icons'), 'dir')

    const plugin = iconsSubpathPlugin()
    plugin.configResolved({ root: appDir })

    // 首次 load 建立缓存
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<old/>')

    const invalidateModule = vi.fn<(mod: { id: string | null }) => void>()
    const modSearch = { id: '\0greypan-icon:lucide:lucideSearch' }
    const modOther = { id: '\0greypan-icon:other:otherIcon' }
    const server = {
      environments: {
        client: {
          moduleGraph: {
            idToModuleMap: new Map([
              [modSearch.id, modSearch],
              [modOther.id, modOther]
            ]),
            invalidateModule
          }
        }
      }
    }

    // 无关文件 / 非 .js / 非法 set 名应早退，不触发失效
    expect(plugin.hotUpdate({ file: path.join(realSetsDir, 'lucide.d.ts'), server })).toBeUndefined()
    expect(plugin.hotUpdate({ file: path.join(baseDir, 'other.js'), server })).toBeUndefined()
    expect(plugin.hotUpdate({ file: path.join(realSetsDir, 'Bad_Name.js'), server })).toBeUndefined()
    expect(invalidateModule).not.toHaveBeenCalled()

    // 原子切换瞬态 unlink：经由独立软链路径传入已删除文件，确保 Linux/macOS 均覆盖父目录 realpath 回退分支
    const aliasPkgDir = path.join(baseDir, 'alias-icons-pkg')
    fs.symlinkSync(realPkgDir, aliasPkgDir, 'dir')
    const aliasLucideFile = path.join(aliasPkgDir, 'dist', 'sets', 'lucide.js')
    fs.rmSync(realLucideFile)
    expect(plugin.hotUpdate({ file: aliasLucideFile, server })).toEqual([])
    expect(invalidateModule).not.toHaveBeenCalled()
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<old/>')

    // 模拟重编更新真实路径文件
    fs.writeFileSync(realLucideFile, 'export const lucideSearch = {"body":"<new/>","width":24,"height":24}\n')
    const result = plugin.hotUpdate({ file: realLucideFile, server })

    expect(result).toEqual([modSearch])
    expect(invalidateModule).toHaveBeenCalledTimes(1)
    expect(invalidateModule).toHaveBeenCalledWith(modSearch)
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<new/>')

    // 未固定 setsDir/root 时，重新 configResolved 应重置缓存并读取新 root 下的图标集
    const nextAppDir = path.join(baseDir, 'apps', 'other')
    const nextPkgDir = path.join(baseDir, 'packages', 'icons-v2')
    const nextSetsDir = path.join(nextPkgDir, 'dist', 'sets')
    fs.mkdirSync(nextSetsDir, { recursive: true })
    fs.writeFileSync(path.join(nextPkgDir, 'package.json'), JSON.stringify({ name: '@greypan/icons' }))
    fs.writeFileSync(
      path.join(nextSetsDir, 'lucide.js'),
      'export const lucideSearch = {"body":"<v2/>","width":24,"height":24}\n'
    )
    fs.mkdirSync(path.join(nextAppDir, 'node_modules', '@greypan'), { recursive: true })
    fs.symlinkSync(nextPkgDir, path.join(nextAppDir, 'node_modules', '@greypan', 'icons'), 'dir')

    plugin.configResolved({ root: nextAppDir })
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<v2/>')
  })

  it('显式 setsDir 缺失时抛错且不永久锁定初始化状态，补建后可正常重试', () => {
    const baseDir = makeTempDir('icons-subpath-retry-')
    const setsDir = path.join(baseDir, 'dist', 'sets')
    const plugin = iconsSubpathPlugin({ setsDir })
    const input = `import { lucideSearch } from '@greypan/icons/lucide'`
    const id = path.join(baseDir, 'src', 'demo.tsx')

    expect(() => plugin.transform(input, id)).toThrow(/Configured setsDir does not exist/)

    fs.mkdirSync(setsDir, { recursive: true })
    expect(() => plugin.transform(input, id)).toThrow(/No icon set modules/)

    fs.writeFileSync(path.join(setsDir, 'lucide.js'), 'export const lucideSearch = {}\n')
    expect(plugin.transform(input, id)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
  })

  it('消费方未安装 @greypan/icons 时抛错而非静默降级为 no-op', () => {
    const emptyConsumer = makeTempDir('icons-subpath-missing-')
    fs.writeFileSync(path.join(emptyConsumer, 'package.json'), JSON.stringify({ name: 'no-icons-consumer' }))

    const plugin = iconsSubpathPlugin({ root: emptyConsumer })
    expect(() =>
      plugin.transform(
        `import { lucideSearch } from '@greypan/icons/lucide'`,
        path.join(emptyConsumer, 'src', 'demo.tsx')
      )
    ).toThrow(/Failed to resolve "@greypan\/icons\/package\.json"/)
  })
})
