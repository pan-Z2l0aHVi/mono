import { StreamLanguage, type LanguageSupport, type StringStream } from '@codemirror/language'

export type CodeLanguageId =
  | 'bash'
  | 'c'
  | 'cpp'
  | 'csharp'
  | 'css'
  | 'diff'
  | 'dockerfile'
  | 'go'
  | 'html'
  | 'ini'
  | 'java'
  | 'javascript'
  | 'json'
  | 'jsonl'
  | 'jsx'
  | 'kotlin'
  | 'less'
  | 'lua'
  | 'php'
  | 'python'
  | 'ruby'
  | 'rust'
  | 'scss'
  | 'sql'
  | 'swift'
  | 'toml'
  | 'tsx'
  | 'typescript'
  | 'vue'
  | 'xml'
  | 'yaml'

/**
 * 与宿主 `apps/interweave/frontend/src/utils/library/preview.ts` 中
 * `CODE_LANGUAGE_BY_EXTENSION` 一一对应的归一化小写后缀映射（43 个）。
 */
export const EXTENSION_TO_LANGUAGE: Readonly<Record<string, CodeLanguageId>> = Object.freeze({
  '.bash': 'bash',
  '.c': 'c',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.cs': 'csharp',
  '.css': 'css',
  '.cxx': 'cpp',
  '.diff': 'diff',
  '.dockerfile': 'dockerfile',
  '.geojson': 'json',
  '.go': 'go',
  '.h': 'c',
  '.hpp': 'cpp',
  '.htm': 'html',
  '.html': 'html',
  '.ini': 'ini',
  '.java': 'java',
  '.js': 'javascript',
  '.json': 'json',
  '.jsonl': 'jsonl',
  '.jsx': 'jsx',
  '.kt': 'kotlin',
  '.less': 'less',
  '.lua': 'lua',
  '.mjs': 'javascript',
  '.ndjson': 'jsonl',
  '.patch': 'diff',
  '.php': 'php',
  '.py': 'python',
  '.rb': 'ruby',
  '.rs': 'rust',
  '.scss': 'scss',
  '.sh': 'bash',
  '.sql': 'sql',
  '.swift': 'swift',
  '.toml': 'toml',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.vue': 'vue',
  '.xml': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.zsh': 'bash'
})

export const SUPPORTED_CODE_EXTENSIONS: readonly string[] = Object.freeze(Object.keys(EXTENSION_TO_LANGUAGE).sort())

/**
 * 从文件路径或文件名解析对应的 CodeMirror 6 语言 ID。
 * 除 `.ext` 后缀外，也兜底识别无后缀的 `Dockerfile`。
 */
export function resolveLanguageId(pathOrName: string): CodeLanguageId | null {
  const trimmed = pathOrName.trim()
  if (!trimmed) return null
  const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? ''
  const lastSlash = Math.max(withoutQuery.lastIndexOf('/'), withoutQuery.lastIndexOf('\\'))
  const base = (lastSlash >= 0 ? withoutQuery.slice(lastSlash + 1) : withoutQuery).toLowerCase()
  if (!base) return null
  if (base === 'dockerfile') return 'dockerfile'
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return null
  const ext = base.slice(dot)
  return EXTENSION_TO_LANGUAGE[ext] ?? null
}

function readJsonString(stream: StringStream): boolean {
  let escaped = false
  while (!stream.eol()) {
    const ch = stream.next()
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '"') return true
  }
  return false
}

/**
 * 面向 `.jsonl` / `.ndjson` 的逐行 JSON 流式高亮器：
 * 每行起始自动重置解析状态，避免单行残缺或非 JSON 内容污染后续行高亮。
 */
export function createJsonlLanguage(): StreamLanguage<Record<string, never>> {
  return StreamLanguage.define<Record<string, never>>({
    name: 'jsonl',
    startState: () => ({}),
    token(stream) {
      if (stream.eatSpace()) return null

      const ch = stream.peek()
      if (ch === '"') {
        stream.next()
        const closed = readJsonString(stream)
        if (!closed) return 'invalid'
        const isKey = Boolean(stream.match(/^\s*:/, false))
        return isKey ? 'propertyName' : 'string'
      }

      if (stream.match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?=$|[\s,}\]])/)) {
        return 'number'
      }

      if (stream.match(/^(?:true|false)(?=$|[\s,}\]])/)) {
        return 'bool'
      }

      if (stream.match(/^null(?=$|[\s,}\]])/)) {
        return 'atom'
      }

      if (ch === '{' || ch === '}' || ch === '[' || ch === ']') {
        stream.next()
        return 'bracket'
      }

      if (ch === ':' || ch === ',') {
        stream.next()
        return 'punctuation'
      }

      if (!stream.match(/^[^\s"{}[\]:,]+/)) stream.next()
      return 'invalid'
    }
  })
}

interface IniState {
  inValue: boolean
  stringQuote: string | null
}

/**
 * 面向 `.ini` 的轻量流式高亮器：
 * 支持 `[section]`、`;`/`#` 注释、`key = value`、引号字符串及值域字面量（布尔/数值）。
 */
export function createIniLanguage(): StreamLanguage<IniState> {
  return StreamLanguage.define<IniState>({
    name: 'ini',
    startState: () => ({ inValue: false, stringQuote: null }),
    token(stream, state) {
      if (stream.sol()) {
        state.inValue = false
        state.stringQuote = null
      }
      if (!state.stringQuote && stream.eatSpace()) return null
      if (!state.inValue && !state.stringQuote && stream.start === stream.indentation()) {
        const first = stream.peek()
        if (first === ';' || first === '#') {
          stream.skipToEnd()
          return 'comment'
        }
        if (first === '[') {
          stream.next()
          while (!stream.eol() && stream.next() !== ']') {
            // 扫描 section 名直至 ]
          }
          return 'heading'
        }
      }

      if (state.stringQuote) {
        const quote = state.stringQuote
        let escaped = false
        while (!stream.eol()) {
          const ch = stream.next()
          if (escaped) {
            escaped = false
            continue
          }
          if (ch === '\\') {
            escaped = true
            continue
          }
          if (ch === quote) {
            state.stringQuote = null
            break
          }
        }
        return 'string'
      }

      if (stream.eatSpace()) return null

      if (!state.inValue) {
        if (stream.match(/^[=:]/)) {
          state.inValue = true
          return 'operator'
        }
        if (stream.match(/^[^=:\s;#]+/)) {
          return 'propertyName'
        }
        stream.next()
        return 'invalid'
      }

      const ch = stream.peek()
      if (ch === ';' || ch === '#') {
        stream.skipToEnd()
        return 'comment'
      }
      if (ch === '"' || ch === "'") {
        state.stringQuote = stream.next() ?? null
        let escaped = false
        while (!stream.eol()) {
          const inner = stream.next()
          if (escaped) {
            escaped = false
            continue
          }
          if (inner === '\\') {
            escaped = true
            continue
          }
          if (inner === state.stringQuote) {
            state.stringQuote = null
            break
          }
        }
        return 'string'
      }
      if (stream.match(/^(?:true|false|yes|no|on|off)(?=$|[\s;#])/i)) {
        return 'bool'
      }
      if (stream.match(/^-?\d+(?:\.\d+)?(?=$|[\s;#])/)) {
        return 'number'
      }
      if (!stream.match(/^[^;#\s"']+/)) stream.next()
      return 'string'
    },
    languageData: {
      commentTokens: { line: ';' }
    }
  })
}

interface TomlState {
  stringType: string | null
  afterEquals: boolean
  arrayDepth: number
}

/**
 * 面向 `.toml` 的边界安全流式高亮器：
 * 修正上游 legacy-modes/toml 对布尔字面量缺少词边界、多行字符串与 `[[table]]` 的边界问题。
 */
export function createTomlLanguage(): StreamLanguage<TomlState> {
  return StreamLanguage.define<TomlState>({
    name: 'toml',
    startState: () => ({ stringType: null, afterEquals: false, arrayDepth: 0 }),
    token(stream, state) {
      if (state.stringType) {
        const delim = state.stringType
        const isMultiline = delim.length === 3
        const allowsEscape = delim[0] === '"'
        while (!stream.eol()) {
          if (stream.match(delim)) {
            state.stringType = null
            return 'string'
          }
          if (allowsEscape && stream.peek() === '\\') {
            stream.next()
            if (!stream.eol()) stream.next()
            continue
          }
          stream.next()
        }
        if (!isMultiline) {
          state.stringType = null
        }
        return 'string'
      }

      if (stream.sol() && state.arrayDepth === 0) {
        state.afterEquals = false
      }
      if (stream.eatSpace()) return null

      const ch = stream.peek()
      if (ch === '#') {
        stream.skipToEnd()
        return 'comment'
      }

      if (!state.afterEquals && ch === '[') {
        if (stream.match(/^\[\[[^\]]+\]\]/) || stream.match(/^\[[^\]]+\]/)) {
          return 'heading'
        }
        stream.next()
        return 'bracket'
      }

      if (ch === '=') {
        stream.next()
        state.afterEquals = true
        return 'operator'
      }

      const opening = stream.match(/^(?:"""|'''|"|')/)
      if (opening && Array.isArray(opening)) {
        const delim = opening[0] ?? '"'
        const isMultiline = delim.length === 3
        const allowsEscape = delim[0] === '"'
        while (!stream.eol()) {
          if (stream.match(delim)) {
            return state.afterEquals ? 'string' : 'propertyName'
          }
          if (allowsEscape && stream.peek() === '\\') {
            stream.next()
            if (!stream.eol()) stream.next()
            continue
          }
          stream.next()
        }
        if (isMultiline) {
          state.stringType = delim
        }
        return state.afterEquals ? 'string' : 'propertyName'
      }

      if (!state.afterEquals) {
        if (stream.match(/^[A-Za-z0-9_.-]+/)) {
          return 'propertyName'
        }
        stream.next()
        return null
      }

      if (ch === '[') {
        stream.next()
        state.arrayDepth += 1
        return 'bracket'
      }
      if (ch === ']') {
        stream.next()
        state.arrayDepth = Math.max(0, state.arrayDepth - 1)
        return 'bracket'
      }
      if (ch === '{' || ch === '}') {
        stream.next()
        return 'brace'
      }
      if (ch === ',' || ch === '.') {
        stream.next()
        return 'punctuation'
      }

      if (stream.match(/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?(?=$|[\s,#\]}])/)) {
        return 'atom'
      }
      if (stream.match(/^(?:true|false)(?=$|[\s,#\]}])/)) {
        return 'bool'
      }
      if (stream.match(/^[+-]?(?:inf|nan)(?=$|[\s,#\]}])/)) {
        return 'number'
      }
      if (
        stream.match(
          /^[+-]?(?:0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?)(?=$|[\s,#\]}])/
        )
      ) {
        return 'number'
      }

      if (!stream.match(/^[^\s,#=[\]{}"']+/)) stream.next()
      return null
    },
    languageData: {
      commentTokens: { line: '#' }
    }
  })
}

type LanguageLoader = () => Promise<LanguageSupport | StreamLanguage<unknown>>

const LANGUAGE_LOADERS: Readonly<Record<CodeLanguageId, LanguageLoader>> = {
  bash: async () => {
    const { shell } = await import('@codemirror/legacy-modes/mode/shell')
    return StreamLanguage.define(shell)
  },
  c: async () => {
    const { c } = await import('@codemirror/legacy-modes/mode/clike')
    return StreamLanguage.define(c)
  },
  cpp: async () => {
    const { cpp } = await import('@codemirror/lang-cpp')
    return cpp()
  },
  csharp: async () => {
    const { csharp } = await import('@codemirror/legacy-modes/mode/clike')
    return StreamLanguage.define(csharp)
  },
  css: async () => {
    const { css } = await import('@codemirror/lang-css')
    return css()
  },
  diff: async () => {
    const { diff } = await import('@codemirror/legacy-modes/mode/diff')
    return StreamLanguage.define(diff)
  },
  dockerfile: async () => {
    const { dockerFile } = await import('@codemirror/legacy-modes/mode/dockerfile')
    return StreamLanguage.define(dockerFile)
  },
  go: async () => {
    const { go } = await import('@codemirror/lang-go')
    return go()
  },
  html: async () => {
    const { html } = await import('@codemirror/lang-html')
    return html()
  },
  ini: async () => createIniLanguage() as StreamLanguage<unknown>,
  java: async () => {
    const { java } = await import('@codemirror/lang-java')
    return java()
  },
  javascript: async () => {
    const { javascript } = await import('@codemirror/lang-javascript')
    return javascript()
  },
  json: async () => {
    const { json } = await import('@codemirror/lang-json')
    return json()
  },
  jsonl: async () => createJsonlLanguage() as StreamLanguage<unknown>,
  jsx: async () => {
    const { javascript } = await import('@codemirror/lang-javascript')
    return javascript({ jsx: true })
  },
  kotlin: async () => {
    const { kotlin } = await import('@codemirror/legacy-modes/mode/clike')
    return StreamLanguage.define(kotlin)
  },
  less: async () => {
    const { less } = await import('@codemirror/lang-less')
    return less()
  },
  lua: async () => {
    const { lua } = await import('@codemirror/legacy-modes/mode/lua')
    return StreamLanguage.define(lua)
  },
  php: async () => {
    const { php } = await import('@codemirror/lang-php')
    return php()
  },
  python: async () => {
    const { python } = await import('@codemirror/lang-python')
    return python()
  },
  ruby: async () => {
    const { ruby } = await import('@codemirror/legacy-modes/mode/ruby')
    return StreamLanguage.define(ruby)
  },
  rust: async () => {
    const { rust } = await import('@codemirror/lang-rust')
    return rust()
  },
  scss: async () => {
    const { sass } = await import('@codemirror/lang-sass')
    return sass({ indented: false })
  },
  sql: async () => {
    const { sql } = await import('@codemirror/lang-sql')
    return sql()
  },
  swift: async () => {
    const { swift } = await import('@codemirror/legacy-modes/mode/swift')
    return StreamLanguage.define(swift)
  },
  toml: async () => createTomlLanguage() as StreamLanguage<unknown>,
  tsx: async () => {
    const { javascript } = await import('@codemirror/lang-javascript')
    return javascript({ jsx: true, typescript: true })
  },
  typescript: async () => {
    const { javascript } = await import('@codemirror/lang-javascript')
    return javascript({ typescript: true })
  },
  vue: async () => {
    const { vue } = await import('@codemirror/lang-vue')
    return vue()
  },
  xml: async () => {
    const { xml } = await import('@codemirror/lang-xml')
    return xml()
  },
  yaml: async () => {
    const { yaml } = await import('@codemirror/lang-yaml')
    return yaml()
  }
}

const languageCache = new Map<CodeLanguageId, Promise<LanguageSupport | StreamLanguage<unknown>>>()

/**
 * 按语言 ID 异步懒加载并缓存 CodeMirror 6 语言扩展。
 */
export function loadLanguageExtension(id: CodeLanguageId): Promise<LanguageSupport | StreamLanguage<unknown>> {
  const cached = languageCache.get(id)
  if (cached) return cached
  const pending = LANGUAGE_LOADERS[id]().catch(error => {
    languageCache.delete(id)
    throw error
  })
  languageCache.set(id, pending)
  return pending
}
