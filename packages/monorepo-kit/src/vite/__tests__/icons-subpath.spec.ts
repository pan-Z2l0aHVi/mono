import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { iconsSubpathPlugin, rewriteBareIconsImports } from '../icons-subpath'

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

describe('rewriteBareIconsImports', () => {
  const prefixes = [
    { set: 'radix-icons', prefix: 'radixIcons' },
    { set: 'uix-sharp', prefix: 'uixSharp' },
    { set: 'lucide', prefix: 'lucide' },
    { set: 'uix', prefix: 'uix' }
  ]

  it('按图标集拆分根入口导入并保留别名', () => {
    const input = `import { lucideSearch, radixIconsReset as resetIcon, lucideCheck } from '@greypan/icons'`
    const output = rewriteBareIconsImports(input, null, prefixes, new Map())
    expect(output).toBe(
      [
        `import { lucideSearch, lucideCheck } from '@greypan/icons/lucide'`,
        `import { radixIconsReset as resetIcon } from '@greypan/icons/radix-icons'`
      ].join('\n')
    )
  })

  it('重叠前缀（uix vs uix-sharp）通过 .d.ts 精确归属不误判 uixSharpPain', () => {
    const setsDir = makeTempSetsDir({
      'uix.d.ts': 'export declare const uixSharpPain: IconifyIcon;\n',
      'uix-sharp.d.ts': 'export declare const uixSharpHome: IconifyIcon;\n'
    })
    const input = `import { uixSharpPain, uixSharpHome } from '@greypan/icons'`
    const output = rewriteBareIconsImports(input, setsDir, prefixes, new Map())
    expect(output).toBe(
      [
        `import { uixSharpPain } from '@greypan/icons/uix'`,
        `import { uixSharpHome } from '@greypan/icons/uix-sharp'`
      ].join('\n')
    )
  })

  it('已经是子路径导入或无匹配时返回 null', () => {
    expect(
      rewriteBareIconsImports(`import { lucideSearch } from '@greypan/icons/lucide'`, null, prefixes, new Map())
    ).toBeNull()
    expect(rewriteBareIconsImports(`const x = 1`, null, prefixes, new Map())).toBeNull()
  })
})

describe('iconsSubpathPlugin', () => {
  it('通过 configResolved 从消费方 root 解析 @greypan/icons 并真正改写裸导入', () => {
    const consumerRoot = makeTempDir('icons-subpath-consumer-')
    fs.writeFileSync(path.join(consumerRoot, 'package.json'), JSON.stringify({ name: 'fixture-consumer' }))

    const iconsPkgDir = path.join(consumerRoot, 'node_modules', '@greypan', 'icons')
    const setsDir = path.join(iconsPkgDir, 'dist', 'sets')
    fs.mkdirSync(setsDir, { recursive: true })
    fs.writeFileSync(path.join(iconsPkgDir, 'package.json'), JSON.stringify({ name: '@greypan/icons' }))
    fs.writeFileSync(path.join(setsDir, 'lucide.js'), 'export const lucideSearch = {}\n')
    fs.writeFileSync(path.join(setsDir, 'radix-icons.js'), 'export const radixIconsReset = {}\n')
    fs.writeFileSync(path.join(setsDir, 'uix.js'), 'export const uixSharpPain = {}\n')
    fs.writeFileSync(path.join(setsDir, 'uix.d.ts'), 'export declare const uixSharpPain: IconifyIcon;\n')
    fs.writeFileSync(path.join(setsDir, 'uix-sharp.js'), 'export const uixSharpHome = {}\n')
    fs.writeFileSync(path.join(setsDir, 'uix-sharp.d.ts'), 'export declare const uixSharpHome: IconifyIcon;\n')

    const plugin = iconsSubpathPlugin()
    plugin.configResolved({ root: consumerRoot })

    const input = `import { lucideSearch, radixIconsReset as resetIcon, uixSharpPain, uixSharpHome } from '@greypan/icons'`
    const result = plugin.transform(input, path.join(consumerRoot, 'src', 'demo.tsx'))

    expect(result).toEqual({
      code: [
        `import { lucideSearch } from '@greypan/icons/lucide'`,
        `import { radixIconsReset as resetIcon } from '@greypan/icons/radix-icons'`,
        `import { uixSharpPain } from '@greypan/icons/uix'`,
        `import { uixSharpHome } from '@greypan/icons/uix-sharp'`
      ].join('\n'),
      map: null
    })

    // node_modules 下的文件不改写
    expect(plugin.transform(input, path.join(consumerRoot, 'node_modules', 'pkg', 'index.js'))).toBeNull()
  })

  it('显式 setsDir 缺失时抛错且不永久锁定初始化状态，补建后可正常重试改写', () => {
    const baseDir = makeTempDir('icons-subpath-retry-')
    const setsDir = path.join(baseDir, 'dist', 'sets')
    const plugin = iconsSubpathPlugin({ setsDir })
    const input = `import { lucideSearch } from '@greypan/icons'`
    const id = path.join(baseDir, 'src', 'demo.tsx')

    // 首次目录不存在：抛错而非静默 no-op
    expect(() => plugin.transform(input, id)).toThrow(/Configured setsDir does not exist/)

    // 创建空目录仍抛错，且不会锁定 initialized
    fs.mkdirSync(setsDir, { recursive: true })
    expect(() => plugin.transform(input, id)).toThrow(/No icon set modules/)

    // 补齐产物后再次调用应成功改写
    fs.writeFileSync(path.join(setsDir, 'lucide.js'), 'export const lucideSearch = {}\n')
    expect(plugin.transform(input, id)).toEqual({
      code: `import { lucideSearch } from '@greypan/icons/lucide'`,
      map: null
    })
  })

  it('消费方未安装 @greypan/icons 时抛错而非静默降级为 no-op', () => {
    const emptyConsumer = makeTempDir('icons-subpath-missing-')
    fs.writeFileSync(path.join(emptyConsumer, 'package.json'), JSON.stringify({ name: 'no-icons-consumer' }))

    const plugin = iconsSubpathPlugin({ root: emptyConsumer })
    expect(() =>
      plugin.transform(`import { lucideSearch } from '@greypan/icons'`, path.join(emptyConsumer, 'src', 'demo.tsx'))
    ).toThrow(/Failed to resolve "@greypan\/icons\/package\.json"/)
  })
})
