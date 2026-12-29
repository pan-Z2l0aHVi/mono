import { createHttpClient, type AppHttpClient, type CreateHttpClientOptions } from '@greypan/http/client'

import { getAuthAdapter, type InterweaveAuthAdapter } from './auth'
import { getApiBaseUrl } from './config'

export interface CreateInterweaveApiClientOptions extends Omit<CreateHttpClientOptions, 'auth'> {
  /** 显式传入鉴权适配器；未传时动态委托给 `getAuthAdapter()`。 */
  authAdapter?: InterweaveAuthAdapter
  /** 设为 `false` 可禁用默认鉴权钩子（例如公开匿名接口客户端）。 */
  enableAuth?: boolean
}

export function createInterweaveApiClient(options: CreateInterweaveApiClientOptions = {}): AppHttpClient {
  const { authAdapter, enableAuth = true, baseUrl, ...rest } = options
  const resolvedBaseUrl = baseUrl ?? getApiBaseUrl()

  return createHttpClient({
    ...rest,
    baseUrl: resolvedBaseUrl,
    auth: enableAuth
      ? {
          getAccessToken: () => (authAdapter ?? getAuthAdapter()).getAccessToken(),
          refreshToken: () => (authAdapter ?? getAuthAdapter()).refreshToken(),
          onAuthFailed: reason => (authAdapter ?? getAuthAdapter()).onAuthFailed?.(reason)
        }
      : undefined
  })
}

let singletonClient: AppHttpClient | null = null

/** 获取 Interweave 默认 HTTP 客户端单例（惰性创建，不在模块加载时强制校验 baseUrl）。 */
export function getApiClient(): AppHttpClient {
  if (!singletonClient) {
    singletonClient = createInterweaveApiClient()
  }
  return singletonClient
}

/** 重置默认 HTTP 客户端单例及其内部鉴权状态（用于登出、切换环境或测试清理）。 */
export function resetApiClient(): void {
  singletonClient?.resetAuthState()
  singletonClient = null
}
