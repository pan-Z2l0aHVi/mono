import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { glob } from 'tinyglobby'

import { fail, type CodeFile } from '../contract'
import { highlight } from '../highlight/node'
import { parseMarkdown } from '../markdown'

import { renderMetaModule, renderMetaTypes } from './render-meta'
import type { GenerateResult, GeneratedFile, MdToMetaOptions, ResolvedOptions } from './types'

/**
 * 生成器的内容寻址哈希：sha256 前 12 位 hex，codeblock 文件名由它稳定。只在 Node 侧的生成路径
 * 注入；`./browser` 与浏览器模块图不经此文件——`markdown.ts` 不静态依赖 `node:crypto`。
 */
export function sha256Prefix12(code: string): string {
  return createHash('sha256').update(code).digest('hex').slice(0, 12)
}

/** 配置里的 glob 允许带 `./`，tinyglobby 的 cwd 匹配不需要它。 */
function normalizePattern(pattern: string): string {
  return pattern.replace(/^\.\//, '')
}

function resolveGenerateOptions(root: string, options: MdToMetaOptions): ResolvedOptions {
  return {
    root,
    input: typeof options.input === 'string' ? [options.input] : [...options.input],
    output: path.resolve(root, options.output),
    codeblock: {
      moduleLangs: options.codeblock?.moduleLangs ? [...options.codeblock.moduleLangs] : [],
      ...(options.codeblock?.derive ? { derive: options.codeblock.derive } : {})
    }
  }
}

/**
 * 归一化单份或数组配置并校验 `output` 无重复：Vite 插件与 CLI 共用同一份口径。
 */
export function resolveGenerateOptionsList(
  root: string,
  options: MdToMetaOptions | readonly MdToMetaOptions[]
): ResolvedOptions[] {
  const list = Array.isArray(options) ? options : [options]
  const resolvedList = list.map(item => resolveGenerateOptions(root, item))
  const seenOutputs = new Set<string>()
  for (const item of resolvedList) {
    if (seenOutputs.has(item.output)) {
      throw new Error(`md-to-meta: 存在重复的 output 目录：${item.output}`)
    }
    seenOutputs.add(item.output)
  }
  return resolvedList
}

/**
 * input 命中的 markdown 文件。只接受 `.md`：匹配到别的扩展名说明配置写宽了，
 * 静默跳过会让「这篇文档为什么没产物」变成一个只能靠猜的问题。
 */
async function resolveInputs(options: ResolvedOptions): Promise<string[]> {
  const patterns = options.input.map(normalizePattern)
  const matched = await glob(patterns, { cwd: options.root, absolute: true, onlyFiles: true })
  const files = matched.toSorted()
  if (files.length === 0) fail(`input 没有匹配到任何文件：${options.input.join('、')}`)
  const others = files.filter(file => !file.endsWith('.md'))
  if (others.length > 0) fail(`input 只接受 .md 文件，匹配到：${others.join('、')}`)
  return files
}

/** 平铺产物按 md 文件名命名；同一 output 里两个同名来源会互相覆盖，必须由调用方改名。 */
function assertUniqueBasenames(files: readonly string[]): Map<string, string> {
  const owners = new Map<string, string>()
  for (const file of files) {
    const base = path.basename(file).slice(0, -'.md'.length)
    const previous = owners.get(base)
    if (previous)
      fail(
        `产物重名：${base}.meta.js 会被两个源文件同时写出——${previous} 与 ${file}。` +
          `请改名其中一个文件，或用 input 缩小匹配范围`
      )
    owners.set(base, file)
  }
  return owners
}

/**
 * 编排一次生成：解析 input → 一个 output 的产物集合。
 *
 * 产物的文件名由引擎固定（`<basename>.meta.js` / `<basename>.meta.d.ts`、`codeblock/` 下按内容
 * 寻址的代码文件）。代码文件逐字节落盘，与围栏原文同源；围栏内容相同就共享同一个文件，
 * 所以同一段代码出现在两篇文档里也只写一份。主题 CSS 由 `mdToMetaTheme` 经虚拟模块提供，不落盘。
 */
export async function generate(options: ResolvedOptions): Promise<GenerateResult> {
  const sources = await resolveInputs(options)
  assertUniqueBasenames(sources)

  const parsedDocs = await Promise.all(
    sources.map(async source => {
      const base = path.basename(source).slice(0, -'.md'.length)
      const parsed = await parseMarkdown(await readFile(source, 'utf8'), source, {
        moduleLangs: options.codeblock.moduleLangs,
        // 产物文件名的唯一口径：生成路径固定 Node sha256，与历史产物逐字节一致。
        hash: sha256Prefix12,
        // 生成路径固定全量 shiki 与自证报错策略，与浏览器侧 runtime-highlight 解耦。
        highlight,
        ...(options.codeblock.derive ? { derive: options.codeblock.derive } : {})
      })
      return { base, parsed }
    })
  )

  const files: GeneratedFile[] = []
  const codeFiles = new Map<string, CodeFile>()

  // 按排序后的 sources 顺序归并，保证并发解析下产物列表与 codeFiles 逐字节确定。
  for (const { base, parsed } of parsedDocs) {
    for (const codeFile of parsed.codeFiles) if (!codeFiles.has(codeFile.path)) codeFiles.set(codeFile.path, codeFile)
    files.push({ path: path.join(options.output, `${base}.meta.js`), content: renderMetaModule(parsed.nodes) })
    files.push({ path: path.join(options.output, `${base}.meta.d.ts`), content: renderMetaTypes() })
  }

  for (const codeFile of [...codeFiles.values()].sort((a, b) => a.path.localeCompare(b.path)))
    files.push({ path: path.join(options.output, normalizePattern(codeFile.path)), content: codeFile.content })

  const paths = new Set<string>()
  for (const file of files) {
    if (paths.has(file.path)) fail(`产物路径重复：${file.path}（两个来源写出了同一个文件）`)
    paths.add(file.path)
  }

  // 只剩一份来源时 basename 映射没有用途；碰撞检查在解析文档前完成，失败得更早。
  return { files, output: options.output }
}
