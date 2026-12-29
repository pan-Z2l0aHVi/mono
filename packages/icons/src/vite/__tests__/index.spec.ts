import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { Plugin } from 'vite'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vite-plus/test'

import iconsDevPluginDefault, {
  iconsDevPlugin,
  rewriteIconsToVirtualModules,
  VIRTUAL_ICON_PREFIX,
  withoutIconOptimizeDeps
} from '../index'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix = 'icons-dev-'): string {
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

  it('重叠前缀（uix vs uix-sharp）通过紧凑或单行 .d.ts 精确归属且不误提对象/函数/联合类型字段', () => {
    const setsDir = makeTempSetsDir({
      'uix.d.ts': [
        "import type { IconifyIcon as I } from '@iconify/types'",
        'export declare const uixOther: I, uixSharpPain: I',
        'export declare const fakeObj: { uixSharpHome: number, uixSharpObjField: string }',
        'export declare const fakeFn: (a: number, uixSharpArg: string) => void',
        'export declare const fakeUnion: I | null',
        'export declare const fakeObjI: { uixSharpObjI: I, uixSharpObjI2: I }',
        ''
      ].join('\n'),
      'uix-sharp.d.ts': 'export declare const uixSharpHome: IconifyIcon;\n'
    })
    const input = `import { uixSharpPain, uixSharpHome } from '@greypan/icons'`
    expect(rewriteIconsToVirtualModules(input, setsDir, prefixes, new Map())).toBe(
      [
        `import { uixSharpPain } from '${VIRTUAL_ICON_PREFIX}uix/uixSharpPain'`,
        `import { uixSharpHome } from '${VIRTUAL_ICON_PREFIX}uix-sharp/uixSharpHome'`
      ].join('\n')
    )
    const unresolved: string[] = []
    expect(
      rewriteIconsToVirtualModules(
        `import { uixSharpObjField, uixSharpArg, uixSharpObjI } from '@greypan/icons'`,
        setsDir,
        prefixes,
        new Map(),
        name => unresolved.push(name)
      )
    ).toBeNull()
    expect(unresolved).toEqual(['uixSharpObjField', 'uixSharpArg', 'uixSharpObjI'])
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

  it('跳过保留子路径 @greypan/icons/vite，不误改写为虚拟图标模块', () => {
    const viteImport = `import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'`
    expect(rewriteIconsToVirtualModules(viteImport, null, prefixes, new Map())).toBeNull()

    const setsDir = makeTempSetsDir({ 'lucide.js': 'export const lucideSearch = {}\n' })
    const plugin = iconsDevPlugin({ setsDir })
    plugin.configResolved({ root: path.dirname(setsDir) })
    expect(plugin.transform(viteImport, `${path.dirname(setsDir)}/src/demo.ts`)).toBeNull()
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
        `const ok = true // example: import { lucideA, lucideB } from '@greypan/icons/lucide'`,
        null,
        prefixes,
        new Map()
      )
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(
        `/* note */ /* import { lucideA, lucideB } from '@greypan/icons/lucide' */`,
        null,
        prefixes,
        new Map()
      )
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(` * import { lucideSearch } from '@greypan/icons/lucide'`, null, prefixes, new Map())
    ).toBeNull()
    expect(
      rewriteIconsToVirtualModules(
        `const url = 'https://example.com'; import { lucideSearch } from '@greypan/icons/lucide'`,
        null,
        prefixes,
        new Map()
      )
    ).toBe(
      `const url = 'https://example.com'; import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`
    )
    expect(
      rewriteIconsToVirtualModules(
        `/* note */ import { lucideSearch } from '@greypan/icons/lucide'`,
        null,
        prefixes,
        new Map()
      )
    ).toBe(`/* note */ import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`)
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

describe('iconsDevPlugin', () => {
  it('默认导出与具名导出指向同一插件工厂函数且类型兼容 vite.Plugin', () => {
    expect(iconsDevPluginDefault).toBe(iconsDevPlugin)
    const plugin = iconsDevPlugin()
    expect(plugin.name).toBe('greypan:icons-dev')
    expectTypeOf(plugin).toExtend<Plugin>()
  })

  it('完成 resolveId / load 单图标加载并返回空 mappings，同时校验非法 ID 与缺失导出', () => {
    const consumerRoot = makeTempDir('icons-dev-consumer-')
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

    const plugin = iconsDevPlugin()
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

  it('跳过非脚本 query、第三方 node_modules 及自身 dist，放行 pnpm @greypan 包', () => {
    const consumerRoot = makeTempDir('icons-dev-filter-')
    const setsDir = makeTempSetsDir({ 'lucide.js': 'export const lucideSearch = {}\n' })
    const plugin = iconsDevPlugin({ setsDir })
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
    expect(plugin.transform(input, path.join(setsDir, 'lucide.js'))).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/App.vue?vue&type=script&setup=true&lang.ts`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    expect(plugin.transform(input, `${consumerRoot}/src/App.vue?vue&type=template&lang.js`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/App.vue?vue&type=style&index=0&lang.js`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/App.vue?vue&type=i18n&index=0&lang.ts`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/App.vue?vue&type=docs&index=0&lang.ts`)).toBeNull()
    expect(plugin.transform(input, `${consumerRoot}/src/App.vue?customType=foo`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    // Windows 盘符大小写不敏感匹配 setsDir（模拟 win32 盘符路径验证真实比较分支）
    const fakeSetsDirUpper = 'C:\\custom-icons\\sets'
    const existsSpy = vi
      .spyOn(fs, 'existsSync')
      .mockImplementation(p => String(p) === fakeSetsDirUpper || p === setsDir)
    const readdirSpy = vi.spyOn(fs, 'readdirSync').mockImplementation(() => ['lucide.js'] as never)
    try {
      const winPlugin = iconsDevPlugin({ setsDir: fakeSetsDirUpper })
      expect(winPlugin.transform(input, 'c:/custom-icons/sets/lucide.js')).toBeNull()
    } finally {
      existsSpy.mockRestore()
      readdirSpy.mockRestore()
    }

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
      plugin.transform(input, '/repo/node_modules/.pnpm/@greypan+icons@0.2.0/node_modules/@greypan/icons/dist/index.js')
    ).toBeNull()
  })

  it('include 选项仅覆盖 node_modules 跳过判定，不绕过安全过滤', () => {
    const consumerRoot = makeTempDir('icons-dev-include-')
    const setsDir = makeTempSetsDir({ 'lucide.js': 'export const lucideSearch = {}\n' })
    const input = `import { lucideSearch } from '@greypan/icons/lucide'`

    const fnPlugin = iconsDevPlugin({ setsDir, include: id => id.includes('/node_modules/my-ui/') })
    fnPlugin.configResolved({ root: consumerRoot })

    expect(fnPlugin.transform(input, `${consumerRoot}/node_modules/my-ui/index.js`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    expect(fnPlugin.transform(input, `${consumerRoot}/node_modules/other-ui/index.js`)).toBeNull()
    // 即使 include 匹配，也不能绕过非脚本 query、\0、扩展名或自身 dist / setsDir
    const allowAll = iconsDevPlugin({ setsDir, include: /./g })
    allowAll.configResolved({ root: consumerRoot })
    expect(allowAll.transform(input, `${consumerRoot}/node_modules/my-ui/index.js`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    // 验证带 /g 与 /y 标志的正则重复调用不因 lastIndex 抖动
    expect(allowAll.transform(input, `${consumerRoot}/node_modules/my-ui/other.js`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    const stickyInclude = iconsDevPlugin({ setsDir, include: /node_modules\/my-ui\//y })
    stickyInclude.configResolved({ root: consumerRoot })
    expect(stickyInclude.transform(input, `${consumerRoot}/node_modules/my-ui/index.js`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    const stickyMatchAll = iconsDevPlugin({ setsDir, include: /./y })
    stickyMatchAll.configResolved({ root: consumerRoot })
    expect(stickyMatchAll.transform(input, `${consumerRoot}/node_modules/my-ui/a.js`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    expect(stickyMatchAll.transform(input, `${consumerRoot}/node_modules/my-ui/b.js`)).toEqual({
      code: `import { lucideSearch } from '${VIRTUAL_ICON_PREFIX}lucide/lucideSearch'`,
      map: null
    })
    expect(allowAll.transform(input, `\0${consumerRoot}/node_modules/my-ui/index.js`)).toBeNull()
    expect(allowAll.transform(input, `${consumerRoot}/node_modules/my-ui/index.js?raw`)).toBeNull()
    expect(allowAll.transform(input, `${consumerRoot}/node_modules/my-ui/style.css`)).toBeNull()
    expect(allowAll.transform(input, `/repo/node_modules/@greypan/icons/dist/index.js`)).toBeNull()
    expect(allowAll.transform(input, `/repo/packages/icons/dist/index.js`)).toBeNull()
    expect(allowAll.transform(input, path.join(setsDir, 'lucide.js'))).toBeNull()
  })

  it('在未指定 setsDir/root 且消费方无 node_modules/@greypan/icons 时回退至同包 dist/sets', () => {
    const baseDir = makeTempDir('icons-dev-sibling-')
    const distViteDir = path.join(baseDir, 'dist', 'vite')
    const distSetsDir = path.join(baseDir, 'dist', 'sets')
    const emptyAppDir = path.join(baseDir, 'consumer')
    fs.mkdirSync(distViteDir, { recursive: true })
    fs.mkdirSync(distSetsDir, { recursive: true })
    fs.mkdirSync(emptyAppDir, { recursive: true })

    fs.copyFileSync(path.resolve(import.meta.dirname, '../index.ts'), path.join(distViteDir, 'index.ts'))
    fs.writeFileSync(
      path.join(distSetsDir, 'lucide.js'),
      'export const lucideSearch = {"body":"<sibling/>","width":24,"height":24}\n'
    )

    const pluginUrl = pathToFileURL(path.join(distViteDir, 'index.ts')).href
    const output = execFileSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--input-type=module',
        '-e',
        `import { iconsDevPlugin } from ${JSON.stringify(pluginUrl)};
         const plugin = iconsDevPlugin();
         plugin.configResolved({ root: process.cwd() });
         const loaded = plugin.load('\\0greypan-icon:lucide:lucideSearch');
         let strictRootError = '';
         try {
           const strictPlugin = iconsDevPlugin({ root: process.cwd() });
           strictPlugin.load('\\0greypan-icon:lucide:lucideSearch');
         } catch (err) {
           strictRootError = err instanceof Error ? err.message : String(err);
         }
         process.stdout.write(JSON.stringify({ loaded, strictRootError }));`
      ],
      { cwd: emptyAppDir, encoding: 'utf8' }
    )
    expect(JSON.parse(output)).toEqual({
      loaded: {
        code: 'export const lucideSearch = {"body":"<sibling/>","width":24,"height":24}\n',
        map: { mappings: '' }
      },
      strictRootError: expect.stringContaining('Failed to resolve "@greypan/icons/package.json"')
    })
  })

  it('在软链 realpath 场景下 hotUpdate 刷新缓存、失效 moduleGraph 并返回失效模块列表', () => {
    const baseDir = makeTempDir('icons-dev-hot-')
    const realPkgDir = path.join(baseDir, 'packages', 'icons')
    const realSetsDir = path.join(realPkgDir, 'dist', 'sets')
    fs.mkdirSync(realSetsDir, { recursive: true })
    fs.writeFileSync(path.join(realPkgDir, 'package.json'), JSON.stringify({ name: '@greypan/icons' }))
    const realLucideFile = path.join(realSetsDir, 'lucide.js')
    fs.writeFileSync(realLucideFile, 'export const lucideSearch = {"body":"<old/>","width":24,"height":24}\n')

    const appDir = path.join(baseDir, 'apps', 'demo')
    fs.mkdirSync(path.join(appDir, 'node_modules', '@greypan'), { recursive: true })
    fs.symlinkSync(realPkgDir, path.join(appDir, 'node_modules', '@greypan', 'icons'), 'dir')

    const plugin = iconsDevPlugin()
    plugin.configResolved({ root: appDir })

    // 首次 load 建立缓存
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<old/>')

    const clientInvalidate = vi.fn<(mod: { id: string | null }) => void>()
    const ssrInvalidate = vi.fn<(mod: { id: string | null }) => void>()
    const modSearch = { id: '\0greypan-icon:lucide:lucideSearch' }
    const modSsrSearch = { id: '\0greypan-icon:lucide:lucideSearch' }
    const modOther = { id: '\0greypan-icon:other:otherIcon' }
    const clientEnv = {
      moduleGraph: {
        idToModuleMap: new Map([
          [modSearch.id, modSearch],
          [modOther.id, modOther]
        ]),
        invalidateModule: clientInvalidate
      }
    }
    const ssrEnv = {
      moduleGraph: {
        idToModuleMap: new Map([
          [modSsrSearch.id, modSsrSearch],
          [modOther.id, modOther]
        ]),
        invalidateModule: ssrInvalidate
      }
    }

    // 无关文件 / 非 .js / 非法 set 名应早退，不触发失效
    expect(
      plugin.hotUpdate.call({ environment: clientEnv }, { file: path.join(realSetsDir, 'lucide.d.ts') })
    ).toBeUndefined()
    expect(plugin.hotUpdate.call({ environment: clientEnv }, { file: path.join(baseDir, 'other.js') })).toBeUndefined()
    expect(
      plugin.hotUpdate.call({ environment: clientEnv }, { file: path.join(realSetsDir, 'Bad_Name.js') })
    ).toBeUndefined()
    expect(clientInvalidate).not.toHaveBeenCalled()

    // 原子切换瞬态 unlink：经由独立软链路径传入已删除文件，确保 Linux/macOS 均覆盖父目录 realpath 回退分支
    const aliasPkgDir = path.join(baseDir, 'alias-icons-pkg')
    fs.symlinkSync(realPkgDir, aliasPkgDir, 'dir')
    const aliasLucideFile = path.join(aliasPkgDir, 'dist', 'sets', 'lucide.js')
    fs.rmSync(realLucideFile)
    expect(plugin.hotUpdate.call({ environment: clientEnv }, { file: aliasLucideFile, type: 'update' })).toEqual([])
    expect(clientInvalidate).not.toHaveBeenCalled()
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<old/>')

    // 模拟重编更新真实路径文件
    fs.writeFileSync(realLucideFile, 'export const lucideSearch = {"body":"<new/>","width":24,"height":24}\n')
    const clientResult = plugin.hotUpdate.call({ environment: clientEnv }, { file: realLucideFile, type: 'update' })
    const ssrResult = plugin.hotUpdate.call({ environment: ssrEnv }, { file: realLucideFile, type: 'update' })

    expect(clientResult).toEqual([modSearch])
    expect(ssrResult).toEqual([modSsrSearch])
    expect(clientInvalidate).toHaveBeenCalledTimes(1)
    expect(clientInvalidate).toHaveBeenCalledWith(modSearch)
    expect(ssrInvalidate).toHaveBeenCalledTimes(1)
    expect(ssrInvalidate).toHaveBeenCalledWith(modSsrSearch)
    expect(plugin.load('\0greypan-icon:lucide:lucideSearch')?.code).toContain('<new/>')

    // 真实 delete（含整个 setsDir 被删除）不应抛 ENOENT，且清空缓存并失效当前环境
    fs.rmSync(realSetsDir, { recursive: true, force: true })
    expect(plugin.hotUpdate.call({ environment: clientEnv }, { file: realLucideFile, type: 'delete' })).toEqual([
      modSearch
    ])
    expect(clientInvalidate).toHaveBeenCalledTimes(2)
    expect(() => plugin.load('\0greypan-icon:lucide:lucideSearch')).toThrow(/ENOENT/)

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
    const baseDir = makeTempDir('icons-dev-retry-')
    const setsDir = path.join(baseDir, 'dist', 'sets')
    const plugin = iconsDevPlugin({ setsDir })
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

  it('显式 options.root 未安装 @greypan/icons 时严格抛错，不回退至同包 dist/sets', () => {
    const emptyConsumer = makeTempDir('icons-dev-missing-')
    fs.writeFileSync(path.join(emptyConsumer, 'package.json'), JSON.stringify({ name: 'no-icons-consumer' }))

    const plugin = iconsDevPlugin({ root: emptyConsumer })
    expect(() =>
      plugin.transform(
        `import { lucideSearch } from '@greypan/icons/lucide'`,
        path.join(emptyConsumer, 'src', 'demo.tsx')
      )
    ).toThrow(/Failed to resolve "@greypan\/icons\/package\.json"/)
  })
})
