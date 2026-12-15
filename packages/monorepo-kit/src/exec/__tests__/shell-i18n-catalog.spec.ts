import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { it } from 'vite-plus/test'

import { defineShellI18nCatalog, extractionConfigSource, parsePo } from '../shell-i18n-catalog'

// `app`、语种与 PO 目录都是装配期参数，测试自带一份；两端应用的真实取值写在各自的 `catalog.spec.ts`。
// 链里会 spawn pnpm 跑 wuchale 抽取，env 显式给一份不依赖开发者 shell 的副本。
const reactCatalog = defineShellI18nCatalog({
  app: 'apps/react-web-ui-demo',
  locales: { source: 'zh-CN', targets: ['en'] },
  directory: 'src/locales'
})
const vueCatalog = defineShellI18nCatalog({
  app: 'apps/vue-web-ui-demo',
  locales: { source: 'zh-CN', targets: ['en'] },
  directory: 'src/locales'
})

type Catalog = ReturnType<typeof defineShellI18nCatalog>

async function failure(catalog: Catalog, root: string): Promise<string> {
  const result = await catalog.make({ root, env: { ...process.env } }).run()
  if (result.ok) assert.fail('expected shell-i18n-catalog to fail')
  return result.error
}

const header = 'msgid ""\nmsgstr ""\n"Language: en\\n"\n"Plural-Forms: nplurals=2; plural=(n != 1);\\n"\n\n'

function entry(msgid: string, msgstr: string): string {
  return `#: src/a.tsx\nmsgid ${JSON.stringify(msgid)}\nmsgstr ${JSON.stringify(msgstr)}\n\n`
}

function pluralEntry(msgid: string, plural: string, translations: readonly string[]): string {
  return `#: src/a.tsx\nmsgid ${JSON.stringify(msgid)}\nmsgid_plural ${JSON.stringify(plural)}\n${translations
    .map((translation, index) => `msgstr[${index}] ${JSON.stringify(translation)}`)
    .join('\n')}\n\n`
}

// parsePo 是门禁唯一的读取路径：它读漏一条，空译文就永远判不出来。
it('parsePo reads msgid and msgstr pairs', async () => {
  const parsed = parsePo(
    `${header}${entry('已复制', 'Copied')}${entry('重试', '')}${entry('多行', 'line one\nline two')}`
  )
  assert.equal(parsed.entries.get('已复制'), 'Copied')
  assert.equal(parsed.entries.get('重试'), '')
  assert.equal(parsed.entries.get('多行'), 'line one\nline two')
  assert.equal(parsed.entries.has(''), false, 'PO header must not count as a message')
  assert.deepEqual(parsed.obsolete, [])
})

// `#~` 块是「代码里已经没有了」的条目，它必须单独报出来，不能混进正常文案数里。
it('parsePo reports obsolete entries', async () => {
  const parsed = parsePo(`${header}${entry('留着', 'Kept')}#~ msgid "废弃"\n#~ msgstr "Dropped"\n\n`)
  assert.equal(parsed.entries.get('留着'), 'Kept')
  assert.deepEqual(parsed.obsolete, ['废弃'])
})

// 复数条目中的 msgid_plural 属于同一条；msgstr[n] 各自保留，不能把空表单与非空表单拼成一条。
it('parsePo keeps every plural msgstr form', async () => {
  const parsed = parsePo(`${header}${pluralEntry('文件', '多个文件', ['File', 'Files'])}`)
  assert.deepEqual(parsed.entries.get('文件'), ['File', 'Files'])
  assert.equal(parsed.pluralCount, 2)
  assert.deepEqual(parsePo(`${header}${pluralEntry('文件', '多个文件', ['', 'Files'])}`).entries.get('文件'), [
    '',
    'Files'
  ])
})

// 目标语种必须填满 header 声明的每个复数表单。
it('target locale must fill every plural form', async () => {
  const root = fixture([])
  const locales = path.join(root, 'apps', 'react-web-ui-demo', 'src', 'locales')
  fs.writeFileSync(path.join(locales, 'zh-CN.po'), `${header}${pluralEntry('文件', '多个文件', ['文件', '多个文件'])}`)
  fs.writeFileSync(path.join(locales, 'en.po'), `${header}${pluralEntry('文件', '多个文件', ['File', ''])}`)
  try {
    assert.match(await failure(reactCatalog, root), /^i18n: en 语料有 1 条空译文/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

function fixture(messages: readonly (readonly [string, string?])[], app = 'react-web-ui-demo'): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-i18n-fixture-'))
  const locales = path.join(root, 'apps', app, 'src', 'locales')
  fs.mkdirSync(locales, { recursive: true })
  const zh = `${header}${messages.map(([zhText]) => entry(zhText, zhText)).join('')}`
  const en = `${header}${messages.map(([zhText, enText]) => entry(zhText, enText ?? '')).join('')}`
  fs.writeFileSync(path.join(locales, 'zh-CN.po'), zh)
  fs.writeFileSync(path.join(locales, 'en.po'), en)
  return root
}

// 空 msgstr 是这条门禁存在的首要理由：英文站会静默退回中文。
it('empty msgstr fails the check', async () => {
  const root = fixture([['已复制', '']])
  try {
    assert.match(await failure(reactCatalog, root), /^i18n: en 语料有 1 条空译文/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 源语料有、译文没有：英文运行时按 msgid 回落，同样静默。
it('missing translation fails the check', async () => {
  const root = fixture([['已复制', 'Copied']])
  const enFile = path.join(root, 'apps', 'react-web-ui-demo', 'src', 'locales', 'en.po')
  fs.writeFileSync(enFile, `${header}${entry('别的', 'Other')}`)
  try {
    assert.match(await failure(reactCatalog, root), /^i18n: en 语料缺 1 条译文/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// Vue 使用同一空译文判据，不能只在聚合输出中列出名字。
it('vue app uses the same empty-translation rule', async () => {
  const root = fixture([['复制代码', '']], 'vue-web-ui-demo')
  try {
    assert.match(await failure(vueCatalog, root), /^i18n: en 语料有 1 条空译文/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// options 是消费方的事实：换一组语种与目录，判据跟着变，不会回头读本仓的 `src/locales`。
it('options drive locales and the PO directory', async () => {
  const root = fixture([['已复制', 'Copied']])
  const directory = path.join(root, 'apps', 'react-web-ui-demo', 'i18n', 'messages')
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(path.join(directory, 'zh-CN.po'), `${header}${entry('已复制', '已复制')}`)
  fs.writeFileSync(path.join(directory, 'ja.po'), `${header}${entry('已复制', '')}`)
  const check = defineShellI18nCatalog({
    app: 'apps/react-web-ui-demo',
    locales: { source: 'zh-CN', targets: ['ja'] },
    directory: 'i18n/messages'
  })
  try {
    assert.match(await failure(check, root), /^i18n: ja 语料有 1 条空译文/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// #, fuzzy 标记表示未人工确认的译文，门禁必须拒绝，避免半成品译文上线。
it('parsePo and catalog check reject fuzzy entries', async () => {
  const fuzzyPo = `${header}#, fuzzy, c-format\n${entry('已复制', 'Copied')}`
  const parsed = parsePo(fuzzyPo)
  assert.deepEqual(parsed.fuzzy, ['已复制'])

  const root = fixture([['已复制', 'Copied']])
  fs.writeFileSync(path.join(root, 'apps', 'react-web-ui-demo', 'src', 'locales', 'en.po'), fuzzyPo)
  try {
    assert.match(await failure(reactCatalog, root), /^i18n: 语料里有 1 条待确认（fuzzy）译文/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 占位符与富文本标签校验：拦截缺失/多余/标签错配，同时放行语序重排与复数单数省略 {0}。
it('placeholder and rich-tag mismatch fails while reordering and singular omission pass', async () => {
  const root = fixture([['共 {0} 项，来自 <0>{1}</0>', 'Total {0} items']])
  try {
    assert.match(await failure(reactCatalog, root), /^i18n: en 语料有 1 条译文占位符或富文本标签与源文不一致/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }

  // 语序重排与复数单数形式省略 {0} 均合法：不应触发占位符报错（仅因无 wuchale.config.js 停在后续抽取步）。
  const okRoot = fixture([['{0} 个文件在 <0>{1}</0>', 'In <0>{1}</0>: {0} files']])
  const locales = path.join(okRoot, 'apps', 'react-web-ui-demo', 'src', 'locales')
  fs.appendFileSync(
    path.join(locales, 'zh-CN.po'),
    pluralEntry('{0} 个文件', '{0} 个文件', ['{0} 个文件', '{0} 个文件'])
  )
  fs.appendFileSync(path.join(locales, 'en.po'), pluralEntry('{0} 个文件', '{0} 个文件', ['One file', '{0} files']))
  try {
    const error = await failure(reactCatalog, okRoot)
    assert.doesNotMatch(error, /占位符或富文本标签/)
  } finally {
    fs.rmSync(okRoot, { recursive: true, force: true })
  }
})

// extractionConfigSource 生成 file:// URL 与多 adapter 遍历逻辑，兼容 string / string[] / object 三种 files 写法。
it('extractionConfigSource uses file URLs and normalizes adapter.files shorthands', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-i18n-config-'))
  try {
    const wuchaleDist = path.join(root, 'node_modules', 'wuchale', 'dist')
    fs.mkdirSync(wuchaleDist, { recursive: true })
    fs.writeFileSync(
      path.join(wuchaleDist, 'index.js'),
      'export const pofile = opts => ({ kind: "pofile", ...opts })\n'
    )
    fs.writeFileSync(
      path.join(root, 'wuchale.config.js'),
      `export default {
  adapters: {
    str: { files: 'src/**/*.vue' },
    arr: { files: ['./src/**/*.ts', 'src/**/*.tsx'] },
    obj: { files: { include: 'src/**/*.js', ignore: ['src/**/*.spec.js'] } }
  }
}\n`
    )
    const outDir = path.join(root, 'out')
    const source = extractionConfigSource(root, outDir)
    assert.match(source, /import base from "file:\/\//)
    assert.match(source, /import \{ pofile \} from "file:\/\//)
    assert.match(source, /Object\.entries\(base\.adapters \?\? \{\}\)/)

    const configFile = path.join(root, 'generated.mjs')
    fs.writeFileSync(configFile, source)
    const loaded = (await import(pathToFileURL(configFile).href)).default
    const rootPosix = root.replaceAll('\\', '/')
    assert.deepEqual(loaded.adapters.str.files, { include: [`${rootPosix}/src/**/*.vue`], ignore: [] })
    assert.deepEqual(loaded.adapters.arr.files, {
      include: [`${rootPosix}/src/**/*.ts`, `${rootPosix}/src/**/*.tsx`],
      ignore: []
    })
    assert.deepEqual(loaded.adapters.obj.files, {
      include: [`${rootPosix}/src/**/*.js`],
      ignore: [`${rootPosix}/src/**/*.spec.js`]
    })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 无空行分隔的相邻条目出现 #, fuzzy 时，只标记下一条而非误伤上一条。
it('parsePo attaches #, fuzzy to the following entry even without a blank line', () => {
  const po = `${header}msgid "旧条目"\nmsgstr "Old"\n#, fuzzy\nmsgid "新条目"\nmsgstr "New"\n`
  const parsed = parsePo(po)
  assert.deepEqual(parsed.fuzzy, ['新条目'])
})

// 复数单数仅允许省略 {0}，漏掉 {1}、重复 {0} 或 nplurals=1 漏掉 {0} 均应拦截。
it('plural placeholder check rejects missing {1}, duplicated {0}, and nplurals=1 omission', async () => {
  const cases: Array<{ zh: string; en: string }> = [
    {
      zh: `${header}${pluralEntry('{0} 个文件在 {1}', '{0} 个文件在 {1}', ['{0} 个文件在 {1}', '{0} 个文件在 {1}'])}`,
      en: `${header}${pluralEntry('{0} 个文件在 {1}', '{0} 个文件在 {1}', ['One file', '{0} files in {1}'])}`
    },
    {
      zh: `${header}${pluralEntry('{0} 个文件', '{0} 个文件', ['{0} 个文件', '{0} 个文件'])}`,
      en: `${header}${pluralEntry('{0} 个文件', '{0} 个文件', ['{0} {0} file', '{0} files'])}`
    },
    {
      zh: `${header.replace('nplurals=2; plural=(n != 1);', 'nplurals=1; plural=0;')}${pluralEntry('{0} 个文件', '{0} 个文件', ['{0} 个文件'])}`,
      en: `${header.replace('nplurals=2; plural=(n != 1);', 'nplurals=1; plural=0;')}${pluralEntry('{0} 个文件', '{0} 个文件', ['Some files'])}`
    }
  ]

  for (const { zh, en } of cases) {
    const root = fixture([])
    const locales = path.join(root, 'apps', 'react-web-ui-demo', 'src', 'locales')
    fs.writeFileSync(path.join(locales, 'zh-CN.po'), zh)
    fs.writeFileSync(path.join(locales, 'en.po'), en)
    try {
      assert.match(await failure(reactCatalog, root), /^i18n: en 语料有 1 条译文占位符或富文本标签与源文不一致/)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  }
})
