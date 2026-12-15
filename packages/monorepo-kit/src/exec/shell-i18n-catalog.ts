import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { definePlugin, rust } from '@greypan/js-kit'

import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'

import { defineExec, type ExecApi } from './exec'

const { andThen, err, ok } = rust

// 前端应用的壳文案走 wuchale：中文是源语种，英文是 PO 里的译文。构建期的 wuchale 插件只按已有
// PO 编译，不抽取新文案，所以「代码加了中文却没进语料」「英文 msgstr 还空着」「fuzzy 未确认」
// 以及「占位符/富文本标签错配」由应用测试复验，避免构建成功掩盖译文缺陷。

export interface ShellI18nCatalogOptions {
  /** 被校验的应用目录，相对仓库根 */
  readonly app: string
  /** 源语种与必须齐全的译文语种 */
  readonly locales: {
    readonly source: string
    readonly targets: readonly string[]
  }
  /** 应用内 PO 语料所在目录，相对应用根 */
  readonly directory: string
}

/** PO 的转义与 JSON 字符串兼容（`\n`、`\"`、`\\`、`\t`），所以字面量直接交给 JSON.parse。 */
function poString(literal: string): string {
  return JSON.parse(literal.trim())
}

/** 解析中的单条 PO 记录：复数条目在 `msgstr[n]` 收齐前先攒在 `pluralForms` 里。 */
interface PoEntry {
  msgid: string
  msgidPlural: string
  msgstr: string
  pluralForms: Map<number, string>
  fuzzy: boolean
}

export interface PoCatalog {
  entries: Map<string, string | string[]>
  pluralIds: Map<string, string>
  obsolete: string[]
  fuzzy: string[]
  pluralCount: number
}

type PoField = 'msgid' | 'msgidPlural' | 'msgstr' | 'pluralForm' | null

/**
 * 只解析这份门禁需要的部分：`msgid` → `msgstr` 的配对、`#~` 废弃条目以及 `#, fuzzy` 标记。
 * 复数条目保留每个 `msgstr[n]` 与 `msgid_plural`，按 header 里的 `nplurals` 校验所有必需译文。
 */
export function parsePo(text: string): PoCatalog {
  const entries = new Map<string, string | string[]>()
  const pluralIds = new Map<string, string>()
  const obsolete: string[] = []
  const fuzzy: string[] = []
  const pluralCount = Number(text.match(/Plural-Forms:\s*nplurals\s*=\s*(\d+)/)?.[1] ?? 1)
  let current: PoEntry | null = null
  let field: PoField = null
  let pluralIndex: number | null = null
  let isObsolete = false
  let nextFuzzy = false

  const close = () => {
    if (current && current.msgid !== '' && !isObsolete) {
      const isPlural = current.msgidPlural !== '' || current.pluralForms.size > 0
      if (isPlural) {
        const { msgid, msgidPlural, pluralForms } = current
        const highestIndex = Math.max(-1, ...pluralForms.keys())
        entries.set(
          msgid,
          Array.from({ length: highestIndex + 1 }, (_, index) => pluralForms.get(index) ?? '')
        )
        if (msgidPlural !== '') pluralIds.set(msgid, msgidPlural)
      } else {
        entries.set(current.msgid, current.msgstr)
      }
      if (current.fuzzy) fuzzy.push(current.msgid)
    }
    if (current && current.msgid !== '' && isObsolete) obsolete.push(current.msgid)
    current = null
    field = null
    pluralIndex = null
    nextFuzzy = false
  }

  const newEntry = (): PoEntry => ({
    msgid: '',
    msgidPlural: '',
    msgstr: '',
    pluralForms: new Map(),
    fuzzy: nextFuzzy
  })

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trimEnd()
    if (line === '') {
      close()
      continue
    }
    const obsoleteLine = line.startsWith('#~')
    const body = obsoleteLine ? line.slice(2).trimStart() : line
    if (!obsoleteLine && body.startsWith('#,')) {
      if (current && (current.msgid !== '' || field !== null)) close()
      const flags = body
        .slice(2)
        .split(',')
        .map(flag => flag.trim())
      if (flags.includes('fuzzy')) {
        nextFuzzy = true
      }
      continue
    }
    if (!obsoleteLine && body.startsWith('#')) continue

    const quoted = body.match(/"(.*)"\s*$/)
    if (quoted) {
      const head = body.slice(0, body.length - quoted[0].length).trim()
      if (head === 'msgid') {
        if (current && current.msgid !== '') close()
        current ??= newEntry()
        isObsolete = obsoleteLine
        field = 'msgid'
        current.msgid += poString(quoted[0])
        continue
      }
      if (head === 'msgid_plural') {
        current ??= newEntry()
        isObsolete = obsoleteLine
        field = 'msgidPlural'
        current.msgidPlural += poString(quoted[0])
        continue
      }
      if (head === 'msgstr') {
        current ??= newEntry()
        isObsolete = obsoleteLine
        field = 'msgstr'
        current.msgstr += poString(quoted[0])
        continue
      }
      const pluralMatch = head.match(/^msgstr\[(\d+)\]$/)
      if (pluralMatch) {
        current ??= newEntry()
        isObsolete = obsoleteLine
        field = 'pluralForm'
        pluralIndex = Number(pluralMatch[1])
        current.pluralForms.set(pluralIndex, (current.pluralForms.get(pluralIndex) ?? '') + poString(quoted[0]))
        continue
      }
      if (field && current) {
        const value = poString(quoted[0])
        if (field === 'pluralForm') {
          if (pluralIndex !== null) {
            current.pluralForms.set(pluralIndex, (current.pluralForms.get(pluralIndex) ?? '') + value)
          }
        } else {
          current[field] += value
        }
        continue
      }
    }
    if (body.startsWith('msgctxt')) {
      if (current) close()
      current = newEntry()
      isObsolete = obsoleteLine
      field = null
    }
  }
  close()
  return { entries, pluralIds, obsolete, fuzzy, pluralCount }
}

interface PlaceholderTokens {
  vars: string[]
  tags: string[]
}

function extractTokens(text: string): PlaceholderTokens {
  const vars = [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort()
  const tags = [...text.matchAll(/<\/?\d+\/?>/g)].map(match => match[0]).sort()
  return { vars, tags }
}

function sameMultiset(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index])
}

function formatIds(ids: readonly string[]): string {
  return ids.map(id => `"${id}"`).join('、')
}

function withoutFirstZero(vars: readonly string[]): string[] | null {
  const index = vars.indexOf('{0}')
  if (index === -1) return null
  return [...vars.slice(0, index), ...vars.slice(index + 1)]
}

/**
 * 校验目标译文的 `{n}` 占位符与 `<n>`/`</n>`/`<n/>` 富文本标签是否与源文匹配。
 * 采用无序多重集比对以允许语序重排（如 `{0}{1}` → `{1}{0}`）；多形态复数条目允许单数形式
 * （`msgstr[0]`）省略计数占位符 `{0}`（如 `"One file"`），但其余占位符与多重度仍须严格匹配。
 */
function hasPlaceholderMismatch(
  msgid: string,
  msgidPlural: string | undefined,
  translation: string | string[]
): boolean {
  if (typeof translation === 'string') {
    const src = extractTokens(msgid)
    const dst = extractTokens(translation)
    return !sameMultiset(src.vars, dst.vars) || !sameMultiset(src.tags, dst.tags)
  }

  const singularSrc = extractTokens(msgid)
  const pluralSrc = extractTokens(msgidPlural ?? msgid)
  const expectedTags = pluralSrc.tags.length >= singularSrc.tags.length ? pluralSrc.tags : singularSrc.tags
  const singularVariants = [singularSrc.vars, pluralSrc.vars]
  const singularWithoutZero = withoutFirstZero(singularSrc.vars)
  if (singularWithoutZero) singularVariants.push(singularWithoutZero)
  const pluralWithoutZero = withoutFirstZero(pluralSrc.vars)
  if (pluralWithoutZero) singularVariants.push(pluralWithoutZero)

  for (const [index, form] of translation.entries()) {
    const dst = extractTokens(form)
    if (!sameMultiset(expectedTags, dst.tags)) return true
    if (index === 0 && translation.length > 1) {
      if (!singularVariants.some(expected => sameMultiset(expected, dst.vars))) return true
    } else if (!sameMultiset(pluralSrc.vars, dst.vars)) {
      return true
    }
  }
  return false
}

function poFile(appDir: string, directory: string, locale: string): string {
  return path.join(appDir, directory, `${locale}.po`)
}

function readPo(appDir: string, directory: string, locale: string): rust.Result<PoCatalog, string> {
  const file = poFile(appDir, directory, locale)
  if (!fs.existsSync(file)) return err(`i18n: ${file} 不存在：壳文案的 ${locale} 语料缺失`)
  return ok(parsePo(fs.readFileSync(file, 'utf8')))
}

const CUSTOM_LOADER_PATTERN = /\.loader(?:\.server)?\.(?:js|ts)$/

/**
 * 复制应用语料目录下的 `*.loader.{js,ts}`（含 `*.loader.server.{js,ts}`）到临时抽取目录，
 * 满足 `loader: 'custom'` adapter（如 `apps/interweave/frontend/src/locales/ts.loader.js`）的存在性校验。
 */
function copyCustomLoaders(appDir: string, directory: string, outDir: string): void {
  const localesDir = path.join(appDir, directory)
  if (!fs.existsSync(localesDir)) return
  for (const entry of fs.readdirSync(localesDir, { withFileTypes: true })) {
    if (!entry.isFile() || !CUSTOM_LOADER_PATTERN.test(entry.name)) continue
    fs.copyFileSync(path.join(localesDir, entry.name), path.join(outDir, entry.name))
  }
}

/**
 * 把 app 自己的 `wuchale.config.js` 改写到临时目录：语种目录、PO 落点与全部 adapter 的文件通配
 * 统一换成绝对路径（使用 `pathToFileURL` 与 POSIX 分隔符兼容 Windows）。
 * CLI 的通配相对**配置文件所在目录**解析，所以不改写的话抽取到的是空集合，门禁会假绿。
 * 配置文件写成源码而不是序列化对象：`storage` 与 `heuristic` 是函数，序列不了。
 */
export function extractionConfigSource(appDir: string, outDir: string): string {
  const q = (value: string): string => JSON.stringify(value)
  const configUrl = pathToFileURL(path.join(appDir, 'wuchale.config.js')).href
  const wuchaleUrl = pathToFileURL(path.join(appDir, 'node_modules', 'wuchale', 'dist', 'index.js')).href
  const appDirPosix = appDir.replaceAll('\\', '/')
  const outPosix = outDir.replaceAll('\\', '/')

  return `import base from ${q(configUrl)}
import { pofile } from ${q(wuchaleUrl)}

const out = ${q(outPosix)}
const appDir = ${q(appDirPosix)}
const absolutize = glob => {
  const normalized = glob.replaceAll('\\\\', '/')
  return normalized.startsWith('/') || /^[A-Za-z]:\\//.test(normalized)
    ? normalized
    : appDir + '/' + normalized.replace(/^\\.\\//, '')
}
const list = value => (value === undefined ? [] : [value].flat())
const normalizeFiles = files =>
  typeof files === 'string' || Array.isArray(files)
    ? { include: list(files).map(absolutize), ignore: [] }
    : {
        include: list(files?.include).map(absolutize),
        ignore: list(files?.ignore).map(absolutize)
      }
const adapters = Object.fromEntries(
  Object.entries(base.adapters ?? {}).map(([key, adapter]) => [
    key,
    {
      ...adapter,
      files: normalizeFiles(adapter.files),
      storage: pofile({ location: out + '/{locale}.po' })
    }
  ])
)

export default {
  ...base,
  localesDir: out,
  adapters,
  ai: null
}
`
}

/**
 * 校验一个应用的壳文案语料：译文齐全、无 fuzzy/废弃条目、占位符一致且与当前源码抽取一致。
 * 链上以 `i18n: ` 起头归因；`app` 是相对仓库根的应用路径，判定作用在哪个应用从装配期就知道。
 */
export const defineShellI18nCatalog = ({ app, locales, directory }: ShellI18nCatalogOptions): Chain =>
  defineRunner()
    .use(defineExec())
    .use(
      definePlugin<{ run: Run }, KitCtx & { run: Run } & ExecApi>(ctx => ({
        run: () =>
          andThen(ctx.run(), async () => {
            const appDir = path.join(ctx.root, app)
            if (!fs.existsSync(appDir)) return err(`i18n: ${app} 不存在`)

            const source = readPo(appDir, directory, locales.source)
            if (!source.ok) return err(source.error)
            const obsolete = [...source.value.obsolete]
            const fuzzy = [...source.value.fuzzy]
            for (const locale of locales.targets) {
              const target = readPo(appDir, directory, locale)
              if (!target.ok) return err(target.error)
              obsolete.push(...target.value.obsolete)
              fuzzy.push(...target.value.fuzzy)
              const missing = [...source.value.entries.keys()].filter(id => !target.value.entries.has(id))
              const extra = [...target.value.entries.keys()].filter(id => !source.value.entries.has(id))
              if (missing.length) {
                return err(`i18n: ${locale} 语料缺 ${missing.length} 条译文：${formatIds(missing)}`)
              }
              const empty = [...target.value.entries]
                .filter(([, translations]) =>
                  Array.isArray(translations)
                    ? translations.length !== target.value.pluralCount ||
                      translations.some(value => value.trim() === '')
                    : translations.trim() === ''
                )
                .map(([msgid]) => msgid)
              if (empty.length) {
                return err(`i18n: ${locale} 语料有 ${empty.length} 条空译文：${formatIds(empty)}`)
              }
              if (extra.length) {
                return err(`i18n: ${locale} 语料混入了源语料没有的文案：${formatIds(extra)}`)
              }
              const mismatched = [...target.value.entries]
                .filter(([msgid, translations]) =>
                  hasPlaceholderMismatch(msgid, source.value.pluralIds.get(msgid), translations)
                )
                .map(([msgid]) => msgid)
              if (mismatched.length) {
                return err(
                  `i18n: ${locale} 语料有 ${mismatched.length} 条译文占位符或富文本标签与源文不一致：${formatIds(mismatched)}`
                )
              }
            }
            if (fuzzy.length) {
              return err(
                `i18n: 语料里有 ${fuzzy.length} 条待确认（fuzzy）译文，核对后移除 #, fuzzy 标记：${formatIds(fuzzy)}`
              )
            }
            if (obsolete.length) {
              return err(
                `i18n: 语料里有 ${obsolete.length} 条废弃（#~）文案，跑一次 wuchale --clean 清掉：${obsolete.join('、')}`
              )
            }

            // 抽取一次到临时目录：PO 是代码里那批中文的判据，只有重新抽取才知道代码现在到底有哪些文案。
            const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-i18n-'))
            try {
              const outDir = path.join(tempDir, 'locales')
              fs.mkdirSync(outDir, { recursive: true })
              for (const locale of [locales.source, ...locales.targets]) {
                fs.copyFileSync(poFile(appDir, directory, locale), path.join(outDir, `${locale}.po`))
              }
              copyCustomLoaders(appDir, directory, outDir)
              const configFile = path.join(tempDir, 'wuchale.check.config.mjs')
              fs.writeFileSync(configFile, extractionConfigSource(appDir, outDir), 'utf8')

              const result = ctx.exec(ctx.pnpm, ['exec', 'wuchale', '--config', configFile, '--clean'], { cwd: appDir })
              if (!result.ok) {
                return err(
                  `i18n: wuchale 抽取失败（exit ${result.status}）：${(result.stderr ?? '').trim() || result.stdout.trim()}`
                )
              }
              const fresh = parsePo(fs.readFileSync(path.join(outDir, `${locales.source}.po`), 'utf8'))
              const freshIds = [...fresh.entries.keys()]
              const committedIds = [...source.value.entries.keys()]
              const notExtracted = freshIds.filter(id => !source.value.entries.has(id))
              const stale = committedIds.filter(id => !fresh.entries.has(id))
              if (notExtracted.length) {
                return err(
                  `i18n: 代码里有 ${notExtracted.length} 条中文没进语料，跑一次 wuchale 抽取：${formatIds(notExtracted)}`
                )
              }
              if (stale.length) {
                return err(`i18n: 语料里有 ${stale.length} 条代码已经不再引用的文案：${formatIds(stale)}`)
              }
            } finally {
              fs.rmSync(tempDir, { recursive: true, force: true })
            }

            return ok(undefined)
          })
      }))
    )
