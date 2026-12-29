export interface ApiEnvLike {
  readonly VITE_API_BASE_URL?: string
  readonly [key: string]: unknown
}

/**
 * 解析当前环境配置的后端 API 基础地址。
 * 未配置时返回 `undefined` 而非在模块加载阶段抛错，确保纯本地桌面模式与 `interweave-demo` 静态构建零报错。
 */
export function getApiBaseUrl(env: ApiEnvLike = import.meta.env): string | undefined {
  const raw = typeof env.VITE_API_BASE_URL === 'string' ? env.VITE_API_BASE_URL.trim() : ''
  if (!raw) return undefined
  return raw.replace(/\/+$/, '')
}
