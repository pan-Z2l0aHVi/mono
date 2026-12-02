import { createContext, useContext } from 'react'

export type OpenSearchHandler = () => void

/** 在根壳向子树注入触发搜索弹窗的回调；无外壳的单测环境安全降级为空函数。 */
export const OpenSearchContext = createContext<OpenSearchHandler>(() => {})

export function useOpenSearch(): OpenSearchHandler {
  return useContext(OpenSearchContext)
}
