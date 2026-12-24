import { definePlugin, type PluginMade } from '@greypan/js-kit'

import { canUseDOM } from '../env'

import { createStorageCore, type StorageLike } from './core'

export type StorageType = 'local' | 'session'

export interface StorageOptions {
  namespace?: string
}

function resolveBrowserStorage(type: StorageType): StorageLike | null {
  if (!canUseDOM()) return null
  try {
    return window[`${type}Storage`] ?? null
  } catch {
    // 受限 iframe 或隐私策略可能在获取 Storage 属性时直接抛 SecurityError
    return null
  }
}

/**
 * 深核心存储插件构造器：内置命名空间、TTL 过期、配额回收、受限存储降级与跨 tab `watch()`，
 * 支持通过 `.use(...)` 组合自定义扩展插件（如加密、压缩、同 tab 同步等）。
 */
export function defineStorage(type: StorageType, options: StorageOptions = {}) {
  return definePlugin(() => {
    const store = resolveBrowserStorage(type)
    const watchTarget = canUseDOM() ? window : null
    return createStorageCore(store, options.namespace, watchTarget)
  })
}

// 单例缓存，确保 namespace 相同时使用同一个 preset 实例
export type StorageInst = PluginMade<typeof defineStorage>
const uniqueInstMap = new Map<string, StorageInst>()
const DEFAULT_INST_KEY = '_default'

function createStoragePreset(type: StorageType, namespace?: string): StorageInst {
  const instKey = `${type}:${namespace ?? DEFAULT_INST_KEY}`

  const cached = uniqueInstMap.get(instKey)
  if (cached) return cached

  const inst = defineStorage(type, { namespace }).make()
  uniqueInstMap.set(instKey, inst)
  return inst
}

export const defineLocal = (namespace?: string): StorageInst => createStoragePreset('local', namespace)
export const defineSession = (namespace?: string): StorageInst => createStoragePreset('session', namespace)

export const local = defineLocal()
export const session = defineSession()
