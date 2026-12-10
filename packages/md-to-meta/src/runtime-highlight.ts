import { createHighlighterCore, type HighlighterCore, type LanguageInput } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

import { visibleText } from './contract'
import { codeToHtmlWithLineNumbers, framePre, plain } from './highlight-shared'

/**
 * 浏览器运行时允许按需加载的语言集合（规范 shiki 语言 ID -> 静态枚举的动态 import）。
 *
 * 使用 `shiki/core` + 纯 JS 正则引擎 + 显式语言表，避免入口 `shiki` 将 200+ 语言包与
 * Oniguruma WASM 全部拖进浏览器打包产物。
 */
const RUNTIME_LANG_LOADERS = {
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  less: () => import('shiki/langs/less.mjs'),
  lua: () => import('shiki/langs/lua.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs')
} as const satisfies Record<string, LanguageInput>

type RuntimeLangId = keyof typeof RUNTIME_LANG_LOADERS

/** 常见语言别名与包管理器命令围栏别名，统一归一到 `RUNTIME_LANG_LOADERS` 的规范 ID。 */
const RUNTIME_LANG_ALIASES: Record<string, RuntimeLangId> = {
  bash: 'shellscript',
  sh: 'shellscript',
  shell: 'shellscript',
  zsh: 'shellscript',
  npm: 'shellscript',
  pnpm: 'shellscript',
  bun: 'shellscript',
  yarn: 'shellscript',
  ts: 'typescript',
  cts: 'typescript',
  mts: 'typescript',
  dockerfile: 'docker',
  js: 'javascript',
  cjs: 'javascript',
  mjs: 'javascript',
  'c#': 'csharp',
  cs: 'csharp',
  'c++': 'cpp',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  yml: 'yaml',
  htm: 'html',
  patch: 'diff'
}

function normalizeRuntimeLang(lang: string): RuntimeLangId | undefined {
  const key = lang.trim().toLowerCase()
  if (!key) return undefined
  if (Object.hasOwn(RUNTIME_LANG_LOADERS, key)) return key as RuntimeLangId
  return RUNTIME_LANG_ALIASES[key]
}

/**
 * 运行时高亮：与生成期共用同一条双主题 + 行号管线（`./highlight-shared`），只把失败策略从「报错」换成
 * 「回退纯文本」——预览是尽力而为的展示面，任何失配都不该让预览崩掉。
 *
 * 单例 highlighter：基于 `shiki/core` + JS regex 引擎，仅打包两套主题与显式声明的 30 种语言 chunk，
 * 按需加载，未用到的语言不会被拉进内存。
 */
let ready: Promise<HighlighterCore> | undefined
const loadingLangs = new Map<RuntimeLangId, Promise<void>>()

function highlighter(): Promise<HighlighterCore> {
  return (ready ??= createHighlighterCore({
    themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
    langs: [],
    engine: createJavaScriptRegexEngine()
  }))
}

async function ensureLanguageLoaded(hl: HighlighterCore, lang: RuntimeLangId): Promise<void> {
  if (hl.getLoadedLanguages().includes(lang)) return
  let pending = loadingLangs.get(lang)
  if (!pending) {
    pending = hl.loadLanguage(RUNTIME_LANG_LOADERS[lang]).catch(err => {
      loadingLangs.delete(lang)
      throw err
    })
    loadingLangs.set(lang, pending)
  }
  await pending
}

export interface RuntimeHighlightOptions {
  /**
   * 允许着色的语言白名单（输入与白名单双向做别名归一化后比对）。给出时白名单之外一律回退纯文本，
   * 不触发语言加载；浏览器宿主用它把运行时着色收敛到自己声明的语言集合。
   */
  allowedLangs?: readonly string[]
}

export async function highlightRuntime(
  code: string,
  lang: string,
  options: RuntimeHighlightOptions = {}
): Promise<string> {
  const canonical = normalizeRuntimeLang(lang)
  if (!canonical) return plain(code)
  if (options.allowedLangs) {
    const allowed = new Set(options.allowedLangs.map(normalizeRuntimeLang).filter(Boolean))
    if (!allowed.has(canonical)) return plain(code)
  }
  try {
    const hl = await highlighter()
    await ensureLanguageLoaded(hl, canonical)
    const framed = framePre(codeToHtmlWithLineNumbers(hl, code, canonical), 'runtime')
    // 与生成期同一条自证，只是失败策略不同：原文被着色器改动时回退纯文本。
    return visibleText(framed) === code ? framed : plain(code)
  } catch {
    return plain(code)
  }
}
