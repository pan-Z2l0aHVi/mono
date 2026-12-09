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

interface Budget {
  remaining: number
}

function appendBudget(parts: string[], text: string, budget: Budget): boolean {
  if (budget.remaining <= 0) return false
  if (text.length <= budget.remaining) {
    parts.push(text)
    budget.remaining -= text.length
    return true
  }
  parts.push(`${text.slice(0, budget.remaining)}…`)
  budget.remaining = 0
  return false
}

function formatError(error: Error, budget: Budget): string {
  const parts: string[] = []
  try {
    const name = typeof error.name === 'string' && error.name ? error.name : 'Error'
    const message = typeof error.message === 'string' ? error.message : ''
    const head = message ? `${name}: ${message}` : name
    appendBudget(parts, head, budget)
    if (budget.remaining > 0 && typeof error.stack === 'string' && error.stack) {
      const stackLines = error.stack.split('\n').slice(1, 3).join('\n')
      if (stackLines) {
        appendBudget(parts, `\n${stackLines}`, budget)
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

function serializeValue(
  value: unknown,
  depth: number,
  maxDepth: number,
  maxKeys: number,
  ancestors: WeakSet<object>,
  budget: Budget
): string {
  if (budget.remaining <= 0) return ''
  try {
    if (value === null) return 'null'
    if (value === undefined) return 'undefined'
    if (typeof value === 'string') {
      if (value.length <= budget.remaining) {
        budget.remaining -= value.length
        return value
      }
      const cut = value.slice(0, budget.remaining)
      budget.remaining = 0
      return `${cut}…`
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      const text = String(value)
      budget.remaining = Math.max(0, budget.remaining - text.length)
      return text
    }
    if (typeof value === 'bigint') {
      const text = `${value.toString()}n`
      budget.remaining = Math.max(0, budget.remaining - text.length)
      return text
    }
    if (typeof value === 'symbol') {
      const text = value.toString()
      budget.remaining = Math.max(0, budget.remaining - text.length)
      return text
    }
    if (typeof value === 'function') {
      const name = value.name || 'anonymous'
      const text = `[Function: ${name}]`
      budget.remaining = Math.max(0, budget.remaining - text.length)
      return text
    }
    if (typeof value !== 'object') {
      return '[Unknown]'
    }

    if (value instanceof Error) {
      return formatError(value, budget)
    }
    if (value instanceof Date) {
      const text = Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString()
      budget.remaining = Math.max(0, budget.remaining - text.length)
      return text
    }
    if (value instanceof RegExp) {
      const text = value.toString()
      budget.remaining = Math.max(0, budget.remaining - text.length)
      return text
    }

    if (ancestors.has(value)) {
      return '[Circular]'
    }
    if (depth >= maxDepth) {
      const tag = safeTag(value)
      return tag ? `[${tag}]` : Array.isArray(value) ? '[Array]' : '[Object]'
    }

    ancestors.add(value)
    try {
      const parts: string[] = []
      if (Array.isArray(value)) {
        if (!appendBudget(parts, '[', budget)) return parts.join('')
        const limit = Math.min(value.length, maxKeys)
        for (let i = 0; i < limit; i += 1) {
          if (i > 0 && !appendBudget(parts, ', ', budget)) break
          const item = serializeNested(value[i], depth + 1, maxDepth, maxKeys, ancestors, budget)
          if (item) parts.push(item)
          if (budget.remaining <= 0) break
        }
        if (value.length > limit && budget.remaining > 0) {
          appendBudget(parts, `, …+${value.length - limit}`, budget)
        }
        if (budget.remaining > 0) appendBudget(parts, ']', budget)
        return parts.join('')
      }

      const keys = Object.keys(value)
      if (keys.length === 0) {
        appendBudget(parts, '{}', budget)
        return parts.join('')
      }
      if (!appendBudget(parts, '{ ', budget)) return parts.join('')
      const limit = Math.min(keys.length, maxKeys)
      for (let i = 0; i < limit; i += 1) {
        if (i > 0 && !appendBudget(parts, ', ', budget)) break
        const key = keys[i]!
        if (!appendBudget(parts, `${key}: `, budget)) break
        const propVal = (value as Record<string, unknown>)[key]
        const serialized = serializeNested(propVal, depth + 1, maxDepth, maxKeys, ancestors, budget)
        if (serialized) parts.push(serialized)
        if (budget.remaining <= 0) break
      }
      if (keys.length > limit && budget.remaining > 0) {
        appendBudget(parts, `, …+${keys.length - limit}`, budget)
      }
      if (budget.remaining > 0) appendBudget(parts, ' }', budget)
      return parts.join('')
    } finally {
      ancestors.delete(value)
    }
  } catch {
    return '[Unserializable]'
  }
}

function serializeNested(
  value: unknown,
  depth: number,
  maxDepth: number,
  maxKeys: number,
  ancestors: WeakSet<object>,
  budget: Budget
): string {
  if (typeof value === 'string') {
    const quoted = JSON.stringify(value)
    if (quoted.length <= budget.remaining) {
      budget.remaining -= quoted.length
      return quoted
    }
    const cut = quoted.slice(0, budget.remaining)
    budget.remaining = 0
    return `${cut}…`
  }
  return serializeValue(value, depth, maxDepth, maxKeys, ancestors, budget)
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
    out.push(serializeValue(args[i], 0, maxDepth, maxKeys, new WeakSet<object>(), { remaining: maxStringLength }))
  }
  if (args.length > count) {
    out.push(`…+${args.length - count} more`)
  }
  return out
}
