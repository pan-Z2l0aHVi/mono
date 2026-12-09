import { isConsoleLevel, type SandboxConsoleEntry } from './console'

export type SandboxTheme = 'light' | 'dark'
export type SandboxStatus = 'loading' | 'ready' | 'error'

export type SandboxGuestMessage =
  | { type: 'codeblock-sandbox:ready'; instance: string; height: number }
  | { type: 'codeblock-sandbox:resize'; instance: string; height: number }
  | { type: 'codeblock-sandbox:error'; instance: string; message: string; height?: number }
  | { type: 'codeblock-sandbox:console'; instance: string; entry: SandboxConsoleEntry }

export type SandboxHostMessage =
  | { type: 'codeblock-sandbox:theme'; instance: string; theme: SandboxTheme }
  | { type: 'codeblock-sandbox:sync'; instance: string }

export function isGuestMessage(data: unknown): data is SandboxGuestMessage {
  if (!data || typeof data !== 'object') return false
  const candidate = data as {
    type?: unknown
    instance?: unknown
    height?: unknown
    message?: unknown
    entry?: unknown
  }
  if (typeof candidate.instance !== 'string') return false
  if (candidate.type === 'codeblock-sandbox:ready' || candidate.type === 'codeblock-sandbox:resize') {
    return typeof candidate.height === 'number' && Number.isFinite(candidate.height)
  }
  if (candidate.type === 'codeblock-sandbox:error') {
    return (
      typeof candidate.message === 'string' &&
      (candidate.height === undefined || (typeof candidate.height === 'number' && Number.isFinite(candidate.height)))
    )
  }
  if (candidate.type === 'codeblock-sandbox:console') {
    const entry = candidate.entry as { level?: unknown; args?: unknown; timestamp?: unknown } | undefined
    if (!entry || typeof entry !== 'object') return false
    if (!isConsoleLevel(entry.level)) return false
    if (!Array.isArray(entry.args) || entry.args.some(arg => typeof arg !== 'string')) return false
    return typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
  }
  return false
}

export function isHostMessage(data: unknown): data is SandboxHostMessage {
  if (!data || typeof data !== 'object') return false
  const candidate = data as { type?: unknown; instance?: unknown; theme?: unknown }
  if (typeof candidate.instance !== 'string') return false
  if (candidate.type === 'codeblock-sandbox:sync') return true
  if (candidate.type === 'codeblock-sandbox:theme') {
    return candidate.theme === 'light' || candidate.theme === 'dark'
  }
  return false
}
