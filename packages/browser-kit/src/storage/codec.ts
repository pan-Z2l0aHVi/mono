const PKG_MARK = '_pkg'

interface Pkg<T> {
  m: typeof PKG_MARK
  v: T
  t?: number
}

export type DecodedPkg<T> = { status: 'missing' } | { status: 'expired' } | { status: 'hit'; value: T }

function isPkg<T>(arg: unknown): arg is Pkg<T> {
  return arg !== null && typeof arg === 'object' && 'm' in arg && arg.m === PKG_MARK && 'v' in arg
}

export function encodePkg<T>(val: T, ttl?: number): string {
  const pkg: Pkg<T> = {
    m: PKG_MARK,
    v: val,
    t: ttl !== undefined ? Date.now() + ttl : undefined
  }
  return JSON.stringify(pkg)
}

export function decodePkg<T>(raw: string | null): DecodedPkg<T> {
  if (raw === null) return { status: 'missing' }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // 非 JSON 字符串按原文返回（兼容外部代码或旧版本写入的裸值）
    return { status: 'hit', value: raw as T }
  }

  if (!isPkg<T>(parsed)) {
    // 合法 JSON 但缺少本库信封时返回原始字符串，不做隐式解析
    return { status: 'hit', value: raw as T }
  }

  if (typeof parsed.t === 'number' && Date.now() >= parsed.t) {
    return { status: 'expired' }
  }

  return { status: 'hit', value: parsed.v }
}
