import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { rewriteBareIconsImports } from '../icons-subpath'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempSetsDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-subpath-'))
  tempDirs.push(dir)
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
