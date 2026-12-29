import { createAppQueryClientConfig, type CreateAppQueryClientOptions } from '@greypan/http/query'
import { QueryClient } from '@tanstack/vue-query'

/** 创建 Interweave 专用的 Vue QueryClient（保留 Vue 子类能力，关闭窗口切回自动重拉）。 */
export function createInterweaveQueryClient(options: CreateAppQueryClientOptions = {}): QueryClient {
  return new QueryClient(
    createAppQueryClientConfig({
      ...options,
      queries: {
        refetchOnWindowFocus: false,
        ...options.queries
      }
    })
  )
}

/** 路由数据层的唯一 QueryClient：守卫预取与页面内 useQuery 共用同一份缓存。 */
export const queryClient = createInterweaveQueryClient()
