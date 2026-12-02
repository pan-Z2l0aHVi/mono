import { inject, provide, type InjectionKey } from 'vue'

export type OpenSearchHandler = () => void

const SEARCH_OPEN_KEY: InjectionKey<OpenSearchHandler> = Symbol('openSearch')

/** 在根壳向子树注入触发搜索弹窗的回调。 */
export function provideOpenSearch(handler: OpenSearchHandler): void {
  provide(SEARCH_OPEN_KEY, handler)
}

/** 读取根壳注入的搜索触发回调；无外壳的单测环境安全降级为空函数。 */
export function useOpenSearch(): OpenSearchHandler {
  return inject(SEARCH_OPEN_KEY, () => {})
}
