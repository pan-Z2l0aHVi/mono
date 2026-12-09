import type { SandboxTheme } from './protocol'

export const DEFAULT_SANDBOX_HTML_FILE = '__codeblock-sandbox.html'

const RESERVED_PARAM_KEYS = new Set(['id', 'theme', 'instance', 'console'])

export function normalizeSandboxHtmlFile(htmlFile: string | undefined): string {
  const trimmed = (htmlFile ?? DEFAULT_SANDBOX_HTML_FILE).trim().replace(/^\/+/, '')
  return trimmed || DEFAULT_SANDBOX_HTML_FILE
}

export function normalizeBaseUrl(baseUrl: string | undefined): string {
  const raw = baseUrl || '/'
  return raw.endsWith('/') ? raw : `${raw}/`
}

export interface BuildSandboxSrcOptions {
  readonly baseUrl?: string
  readonly sandboxHtmlFile?: string
  readonly sandboxId: string
  readonly theme: SandboxTheme
  readonly instance: string
  readonly reservedParams?: Readonly<Record<string, string>>
  readonly extraParams?: Readonly<Record<string, string>>
}

export function buildSandboxSrc(options: BuildSandboxSrcOptions): string {
  const params = new URLSearchParams()
  if (options.extraParams) {
    for (const [key, value] of Object.entries(options.extraParams)) {
      if (RESERVED_PARAM_KEYS.has(key)) continue
      params.set(key, value)
    }
  }
  params.set('id', options.sandboxId)
  params.set('theme', options.theme)
  params.set('instance', options.instance)
  if (options.reservedParams) {
    for (const [key, value] of Object.entries(options.reservedParams)) {
      params.set(key, value)
    }
  }
  const htmlFile = normalizeSandboxHtmlFile(options.sandboxHtmlFile)
  return `${normalizeBaseUrl(options.baseUrl)}${htmlFile}?${params.toString()}`
}

export interface ParsedSandboxParams {
  readonly id: string
  readonly instance: string
  readonly theme: SandboxTheme
  readonly consoleEnabled: boolean
  readonly params: URLSearchParams
}

export function parseSandboxParams(search: string): ParsedSandboxParams {
  const params = new URLSearchParams(search)
  return {
    id: params.get('id') ?? '',
    instance: params.get('instance') ?? '',
    theme: params.get('theme') === 'dark' ? 'dark' : 'light',
    consoleEnabled: params.get('console') === '1',
    params
  }
}
