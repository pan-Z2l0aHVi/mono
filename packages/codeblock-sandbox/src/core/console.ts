export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug'

export const CONSOLE_LEVELS: readonly ConsoleLevel[] = ['log', 'info', 'warn', 'error', 'debug']
const CONSOLE_LEVEL_SET = new Set<string>(CONSOLE_LEVELS)

export interface SandboxConsoleEntry {
  readonly level: ConsoleLevel
  readonly args: readonly string[]
  readonly timestamp: number
}

export interface SerializeConsoleLimits {
  readonly maxArgs?: number
  readonly maxDepth?: number
  readonly maxKeys?: number
  readonly maxStringLength?: number
}

const DEFAULT_MAX_ARGS = 20
const DEFAULT_MAX_DEPTH = 3
const DEFAULT_MAX_KEYS = 30
const DEFAULT_MAX_STRING_LENGTH = 1000

export function isConsoleLevel(value: unknown): value is ConsoleLevel {
  return typeof value === 'string' && CONSOLE_LEVEL_SET.has(value)
}

interface SerializeContext {
  readonly maxDepth: number
  readonly maxKeys: number
  readonly ancestors: WeakSet<object>
  remaining: number
}

function consumeBudget(text: string, ctx: SerializeContext): string {
  if (ctx.remaining <= 0) return ''
  if (text.length <= ctx.remaining) {
    ctx.remaining -= text.length
    return text
  }
  const cut = text.slice(0, ctx.remaining)
  ctx.remaining = 0
  return `${cut}…`
}

function appendBudget(parts: string[], text: string, ctx: SerializeContext): boolean {
  if (ctx.remaining <= 0) return false
  const chunk = consumeBudget(text, ctx)
  if (chunk) parts.push(chunk)
  return ctx.remaining > 0
}

function formatError(error: Error, ctx: SerializeContext): string {
  const parts: string[] = []
  try {
    const name = typeof error.name === 'string' && error.name ? error.name : 'Error'
    const message = typeof error.message === 'string' ? error.message : ''
    const head = message ? `${name}: ${message}` : name
    appendBudget(parts, head, ctx)
    if (ctx.remaining > 0 && typeof error.stack === 'string' && error.stack) {
      const stackLines = error.stack.split('\n').slice(1, 3).join('\n')
      if (stackLines) {
        appendBudget(parts, `\n${stackLines}`, ctx)
      }
    }
    return parts.join('')
  } catch {
    return '[Error]'
  }
}

function safeTag(value: object): string {
  try {
    const tag = Reflect.get(value, Symbol.toStringTag)
    return typeof tag === 'string' && tag ? tag : ''
  } catch {
    return ''
  }
}

function serializeValue(value: unknown, depth: number, ctx: SerializeContext): string {
  if (ctx.remaining <= 0) return ''
  try {
    if (value === null) return consumeBudget('null', ctx)
    if (value === undefined) return consumeBudget('undefined', ctx)
    if (typeof value === 'string') return consumeBudget(value, ctx)
    if (typeof value === 'number' || typeof value === 'boolean') return consumeBudget(String(value), ctx)
    if (typeof value === 'bigint') return consumeBudget(`${value.toString()}n`, ctx)
    if (typeof value === 'symbol') return consumeBudget(value.toString(), ctx)
    if (typeof value === 'function') return consumeBudget(`[Function: ${value.name || 'anonymous'}]`, ctx)
    if (typeof value !== 'object') return '[Unknown]'

    if (value instanceof Error) return formatError(value, ctx)
    if (value instanceof Date) {
      return consumeBudget(Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString(), ctx)
    }
    if (value instanceof RegExp) return consumeBudget(value.toString(), ctx)

    if (ctx.ancestors.has(value)) return '[Circular]'
    if (depth >= ctx.maxDepth) {
      const tag = safeTag(value)
      return tag ? `[${tag}]` : Array.isArray(value) ? '[Array]' : '[Object]'
    }

    ctx.ancestors.add(value)
    try {
      const parts: string[] = []
      if (Array.isArray(value)) {
        if (!appendBudget(parts, '[', ctx)) return parts.join('')
        const limit = Math.min(value.length, ctx.maxKeys)
        for (let i = 0; i < limit; i += 1) {
          if (i > 0 && !appendBudget(parts, ', ', ctx)) break
          const item = serializeNested(value[i], depth + 1, ctx)
          if (item) parts.push(item)
          if (ctx.remaining <= 0) break
        }
        if (value.length > limit && ctx.remaining > 0) {
          appendBudget(parts, `, …+${value.length - limit}`, ctx)
        }
        if (ctx.remaining > 0) appendBudget(parts, ']', ctx)
        return parts.join('')
      }

      const keys = Object.keys(value)
      if (keys.length === 0) {
        appendBudget(parts, '{}', ctx)
        return parts.join('')
      }
      if (!appendBudget(parts, '{ ', ctx)) return parts.join('')
      const limit = Math.min(keys.length, ctx.maxKeys)
      for (let i = 0; i < limit; i += 1) {
        if (i > 0 && !appendBudget(parts, ', ', ctx)) break
        const key = keys[i]!
        if (!appendBudget(parts, `${key}: `, ctx)) break
        const propVal = (value as Record<string, unknown>)[key]
        const serialized = serializeNested(propVal, depth + 1, ctx)
        if (serialized) parts.push(serialized)
        if (ctx.remaining <= 0) break
      }
      if (keys.length > limit && ctx.remaining > 0) {
        appendBudget(parts, `, …+${keys.length - limit}`, ctx)
      }
      if (ctx.remaining > 0) appendBudget(parts, ' }', ctx)
      return parts.join('')
    } finally {
      ctx.ancestors.delete(value)
    }
  } catch {
    return '[Unserializable]'
  }
}

function serializeNested(value: unknown, depth: number, ctx: SerializeContext): string {
  if (typeof value === 'string') {
    return consumeBudget(JSON.stringify(value), ctx)
  }
  return serializeValue(value, depth, ctx)
}

/**
 * 安全序列化 console 参数：
 * - 单参数字符预算短路递归，避免深对象乘性内存爆炸；
 * - 祖先集合回溯精确识别真环（不误判共享引用）；
 * - 防御 `Object.create(null)`、`Symbol`、`BigInt`、异常 `Proxy`/getter。
 */
export function serializeConsoleArgs(args: readonly unknown[], limits: SerializeConsoleLimits = {}): string[] {
  const maxArgs = limits.maxArgs ?? DEFAULT_MAX_ARGS
  const maxDepth = limits.maxDepth ?? DEFAULT_MAX_DEPTH
  const maxKeys = limits.maxKeys ?? DEFAULT_MAX_KEYS
  const maxStringLength = limits.maxStringLength ?? DEFAULT_MAX_STRING_LENGTH

  const count = Math.min(args.length, Math.max(0, maxArgs))
  const out: string[] = []
  for (let i = 0; i < count; i += 1) {
    const ctx: SerializeContext = {
      maxDepth,
      maxKeys,
      ancestors: new WeakSet<object>(),
      remaining: maxStringLength
    }
    out.push(serializeValue(args[i], 0, ctx))
  }
  if (args.length > count) {
    out.push(`…+${args.length - count} more`)
  }
  return out
}
