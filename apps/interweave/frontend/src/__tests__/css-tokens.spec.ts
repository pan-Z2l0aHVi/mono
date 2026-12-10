import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

const FRONTEND_SRC = resolve(import.meta.dirname, '..')
const WEB_UI_SRC = resolve(import.meta.dirname, '../../../../../packages/web-ui/src')

/**
 * PR 1 过渡豁免：GalleryCard.vue:838 尚依赖 --wui-internal-checkbox-radius。
 * TODO(PR3): packages/web-ui 公开 --wui-checkbox-radius 并迁移 GalleryCard.vue 后清空此集合。
 */
const TRANSITIONAL_INTERNAL_EXEMPTIONS = new Set<string>(['--wui-internal-checkbox-radius'])

function collectFiles(dir: string, extensions: Set<string>): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      results.push(...collectFiles(full, extensions))
    } else if (extensions.has(extname(entry))) {
      results.push(full)
    }
  }
  return results
}

function stripComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(?<!:)\/\/.*$/gm, '')
}

function extractPublicWebUiTokens(): Set<string> {
  const tokens = new Set<string>()
  const files = collectFiles(WEB_UI_SRC, new Set(['.css', '.ts']))
  const tokenRe = /--wui-[a-z0-9-]+/g
  for (const file of files) {
    const text = stripComments(readFileSync(file, 'utf8'))
    for (const match of text.matchAll(tokenRe)) {
      const token = match[0]
      if (token.startsWith('--wui-internal-')) continue
      // 过滤动态前缀拼接（如 `--wui-duration-drawer-`）
      if (token.endsWith('-')) continue
      tokens.add(token)
    }
  }
  return tokens
}

describe('CSS --wui-* 令牌静态门禁', () => {
  it('应用源码不得引用未定义或私有 --wui-internal-* 令牌', () => {
    const whitelist = extractPublicWebUiTokens()
    expect(whitelist.size).toBeGreaterThan(50)

    const frontendFiles = collectFiles(FRONTEND_SRC, new Set(['.vue', '.css', '.ts']))
    const tokenRe = /--wui-[a-z0-9-]+/g
    const violations: string[] = []

    for (const file of frontendFiles) {
      const text = stripComments(readFileSync(file, 'utf8'))
      const rel = relative(FRONTEND_SRC, file)
      for (const match of text.matchAll(tokenRe)) {
        const token = match[0]
        if (token.endsWith('-')) continue
        if (token.startsWith('--wui-internal-')) {
          if (!TRANSITIONAL_INTERNAL_EXEMPTIONS.has(token)) {
            violations.push(`${rel}: 禁止引用私有令牌 ${token}`)
          }
          continue
        }
        if (!whitelist.has(token)) {
          violations.push(`${rel}: 未定义令牌 ${token}`)
        }
      }
    }

    expect(violations).toEqual([])
  })
})
