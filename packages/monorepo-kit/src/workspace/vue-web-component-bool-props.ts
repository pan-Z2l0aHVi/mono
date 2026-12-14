import fs from 'node:fs'
import path from 'node:path'

import { definePlugin, rust } from '@greypan/js-kit'

import { type Chain, defineRunner, type KitCtx, type Run } from '../runner/runner'

const { err, ok } = rust

const BUILTIN_EXCLUDED_DIRS = new Set(['node_modules', 'dist', 'generated', '.git'])

export interface VueWebComponentBoolPropsOptions {
  /** 声明 `@property({ type: Boolean })` 的组件源码目录（仓库相对） */
  readonly componentsDir: string
  /** 目标 Web Component 标签前缀，例如 `web-ui-` */
  readonly tagPrefix: string
  /** 与宿主框架原生重名、会跳过 DOM property 路径的单词布尔属性列表 */
  readonly nativeCollidingBoolAttrs: readonly string[]
  /** 扫描 `.vue` 文件的目录列表（仓库相对） */
  readonly vueSearchDirs: readonly string[]
  /** 扫描 ```` ```vue ```` 围栏代码块的 Markdown 文档目录列表（仓库相对） */
  readonly docsDirs?: readonly string[]
}

export interface UnsafeVueWebComponentBoolBinding {
  readonly line: number
  readonly attr: string
  readonly suggestion: string
}

function toPosix(filePath: string): string {
  return filePath.replaceAll('\\', '/')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, ch => `-${ch.toLowerCase()}`)
}

function toCamelCase(name: string): string {
  return name.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase())
}

function balancedBraceEnd(source: string, openIndex: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i]
    if (quote) {
      if (ch === quote && source[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function stripTsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, match => match.replace(/[^\n]/g, ' '))
}

/**
 * 从组件源码目录收集高危布尔 attribute：
 * 1. 多词 kebab-case（含 `-`）；
 * 2. 命中 `nativeCollidingBoolAttrs` 的单词布尔属性。
 */
export function collectHazardousBoolAttrs(
  componentsAbsDir: string,
  nativeCollidingBoolAttrs: ReadonlySet<string>
): Set<string> {
  const attrs = new Set<string>()
  const files: string[] = []

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === '__tests__' || BUILTIN_EXCLUDED_DIRS.has(entry.name)) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && entry.name.endsWith('.ts')) files.push(full)
    }
  }
  walk(componentsAbsDir)

  const decoratorRe = /@property\s*\(\s*\{/g
  for (const file of files) {
    const cleaned = stripTsComments(fs.readFileSync(file, 'utf8'))
    for (const match of cleaned.matchAll(decoratorRe)) {
      const openBrace = match.index + match[0].length - 1
      const closeBrace = balancedBraceEnd(cleaned, openBrace)
      if (closeBrace === -1) continue
      const optionsText = cleaned.slice(openBrace + 1, closeBrace)
      if (!/\btype\s*:\s*Boolean\b/.test(optionsText)) continue
      if (/\battribute\s*:\s*false\b/.test(optionsText)) continue

      const tail = cleaned.slice(closeBrace + 1)
      const memberMatch = tail.match(/^\s*\)\s*(?:override\s+)?(?:get\s+)?([a-zA-Z0-9_]+)/)
      if (!memberMatch) continue

      const attrMatch = optionsText.match(/\battribute\s*:\s*['"]([a-zA-Z0-9-]+)['"]/)
      const attrName = toKebabCase(attrMatch ? attrMatch[1]! : memberMatch[1]!)
      if (attrName.includes('-') || nativeCollidingBoolAttrs.has(attrName)) {
        attrs.add(attrName)
      }
    }
  }

  return attrs
}

/**
 * 从 `.vue` SFC 提取顶层 `<template>` 区间并计算起始行偏移；支持内部嵌套 `<template v-if>`。
 */
export function extractVueTopLevelTemplate(sfcSource: string): { content: string; lineOffset: number } | null {
  const openMatch = /<template(?:\s[^>]*)?>/i.exec(sfcSource)
  if (!openMatch) return null

  const contentStart = openMatch.index + openMatch[0].length
  const lineOffset = sfcSource.slice(0, contentStart).split('\n').length - 1
  const tagRe = /<\/?template(?=\s|>)/gi
  tagRe.lastIndex = contentStart

  let depth = 1
  for (let match = tagRe.exec(sfcSource); match !== null; match = tagRe.exec(sfcSource)) {
    if (match[0].startsWith('</')) {
      depth -= 1
      if (depth === 0) {
        return { content: sfcSource.slice(contentStart, match.index), lineOffset }
      }
    } else {
      depth += 1
    }
  }
  return null
}

function stripHtmlCommentsPreserveLines(template: string): string {
  return template.replace(/<!--[\s\S]*?-->/g, match => match.replace(/[^\n]/g, ' '))
}

function isSafeBoolBindingExpression(expr: string): boolean {
  const trimmed = expr.trim()
  if (trimmed === 'true' || trimmed === 'undefined' || trimmed === 'null') return true

  // `a || undefined`（且非 `... ? false : undefined` 伪装）
  if (/\|\|\s*(?:undefined|null)\b/.test(trimmed) && !/\?\s*false\s*:|:\s*false\b/.test(trimmed)) {
    return true
  }

  // 三元表达式仅当两支结果均属于 `true` / `undefined` / `null` 时放行，`cond ? false : undefined` 必须拦截
  const ternaryMatch = trimmed.match(/^[^?]+\?\s*([^:]+?)\s*:\s*(.+)$/)
  if (ternaryMatch) {
    const left = ternaryMatch[1]!.trim()
    const right = ternaryMatch[2]!.trim()
    const allowedBranch = (branch: string) => branch === 'true' || branch === 'undefined' || branch === 'null'
    return allowedBranch(left) && allowedBranch(right)
  }

  return false
}

/**
 * 扫描 Vue 模板片段中的 `<${tagPrefix}*>` 动态绑定，返回违规列表。
 */
export function findUnsafeVueBoolBindings(
  template: string,
  tagPrefix: string,
  hazardousAttrs: ReadonlySet<string>,
  lineOffset = 0
): UnsafeVueWebComponentBoolBinding[] {
  const sanitized = stripHtmlCommentsPreserveLines(template)
  const violations: UnsafeVueWebComponentBoolBinding[] = []
  const tagStartRe = new RegExp(`<${escapeRegExp(tagPrefix)}[a-z0-9-]+(?=[\\s>])`, 'g')

  for (const startMatch of sanitized.matchAll(tagStartRe)) {
    const startIdx = startMatch.index
    let i = startIdx + startMatch[0].length
    let quote: string | null = null
    while (i < sanitized.length) {
      const ch = sanitized[i]
      if (quote) {
        if (ch === quote && sanitized[i - 1] !== '\\') quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        break
      }
      i += 1
    }

    const tagText = sanitized.slice(startIdx, i + 1)
    const baseLine = sanitized.slice(0, startIdx).split('\n').length + lineOffset

    const bindingRe = /(?:^|\s)(?::|v-bind:)([a-zA-Z][a-zA-Z0-9-]*)(?!\.prop\b)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    for (const bindMatch of tagText.matchAll(bindingRe)) {
      const rawAttr = bindMatch[1]!
      if (!hazardousAttrs.has(rawAttr)) continue
      const expr = bindMatch[2] ?? bindMatch[3] ?? ''
      if (isSafeBoolBindingExpression(expr)) continue

      const relativeLine = tagText.slice(0, bindMatch.index).split('\n').length - 1
      violations.push({
        line: baseLine + relativeLine,
        attr: rawAttr,
        suggestion: `.${toCamelCase(rawAttr)}="${expr}" or :${rawAttr}="${expr} || undefined"`
      })
    }
  }

  return violations
}

function collectFiles(dir: string, ext: string, results: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || BUILTIN_EXCLUDED_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) collectFiles(full, ext, results)
    else if (entry.isFile() && entry.name.endsWith(ext)) results.push(full)
  }
}

export const defineVueWebComponentBoolProps = (options: VueWebComponentBoolPropsOptions): Chain =>
  defineRunner().use(
    definePlugin<{ run: Run }, KitCtx>(ctx => ({
      run: async () => {
        const tagPrefix = options.tagPrefix.trim()
        if (!tagPrefix) {
          return err('vue: tagPrefix must be non-empty')
        }

        const componentsAbsDir = path.resolve(ctx.root, options.componentsDir)
        if (!fs.existsSync(componentsAbsDir)) {
          return err(`vue: missing componentsDir ${toPosix(options.componentsDir)}`)
        }

        const nativeColliding = new Set(options.nativeCollidingBoolAttrs.map(attr => toKebabCase(attr)))
        const hazardousAttrs = collectHazardousBoolAttrs(componentsAbsDir, nativeColliding)
        if (hazardousAttrs.size === 0) {
          return err(`vue: no hazardous boolean attributes discovered under ${toPosix(options.componentsDir)}`)
        }

        const violations: string[] = []
        let totalVueFiles = 0

        for (const relDir of options.vueSearchDirs) {
          const absDir = path.resolve(ctx.root, relDir)
          if (!fs.existsSync(absDir)) {
            return err(`vue: missing vueSearchDir ${toPosix(relDir)}`)
          }
          const files: string[] = []
          collectFiles(absDir, '.vue', files)
          totalVueFiles += files.length

          for (const file of files) {
            const template = extractVueTopLevelTemplate(fs.readFileSync(file, 'utf8'))
            if (!template) continue
            const relPath = toPosix(path.relative(ctx.root, file))
            for (const v of findUnsafeVueBoolBindings(
              template.content,
              tagPrefix,
              hazardousAttrs,
              template.lineOffset
            )) {
              violations.push(
                `${relPath}:${v.line}: unsafe Vue binding :${v.attr} on <${tagPrefix}*>; use ${v.suggestion}`
              )
            }
          }
        }

        if (totalVueFiles === 0) {
          return err('vue: no .vue files scanned under vueSearchDirs')
        }

        const vueFenceRe = /```vue[^\n]*\n([\s\S]*?)```/g
        for (const relDir of options.docsDirs ?? []) {
          const absDir = path.resolve(ctx.root, relDir)
          if (!fs.existsSync(absDir)) {
            return err(`vue: missing docsDir ${toPosix(relDir)}`)
          }
          const mdFiles: string[] = []
          collectFiles(absDir, '.md', mdFiles)
          for (const file of mdFiles) {
            const content = fs.readFileSync(file, 'utf8')
            const relPath = toPosix(path.relative(ctx.root, file))
            for (const fenceMatch of content.matchAll(vueFenceRe)) {
              const lineOffset = content.slice(0, fenceMatch.index).split('\n').length
              for (const v of findUnsafeVueBoolBindings(fenceMatch[1]!, tagPrefix, hazardousAttrs, lineOffset)) {
                violations.push(
                  `${relPath}:${v.line}: unsafe Vue binding :${v.attr} on <${tagPrefix}*>; use ${v.suggestion}`
                )
              }
            }
          }
        }

        return violations.length > 0 ? err(`vue: ${violations.join('\n')}`) : ok(undefined)
      }
    }))
  )
