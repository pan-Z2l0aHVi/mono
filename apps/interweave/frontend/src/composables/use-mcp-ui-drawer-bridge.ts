import { onScopeDispose, reactive, watch } from 'vue'

export type McpUiDrawerKind = 'none' | 'preview' | 'detail' | 'web_preview'
export type McpUiDrawerRoute = 'library' | 'gallery' | 'map'

export interface McpUiDrawerController {
  canHandleResource?: (resourceId: string) => boolean
  openPreview: (resourceId: string) => Promise<void> | void
  openDetail: (resourceId: string) => Promise<void> | void
  closePreview: () => Promise<void> | void
  closeDetail: () => Promise<void> | void
}

export const mcpUiDrawerState = reactive<{
  kind: McpUiDrawerKind
  resourceId: string
}>({
  kind: 'none',
  resourceId: ''
})

const controllers = reactive<Partial<Record<McpUiDrawerRoute, McpUiDrawerController>>>({})

export function setMcpUiDrawerState(kind: McpUiDrawerKind, resourceId = '') {
  mcpUiDrawerState.kind = kind
  mcpUiDrawerState.resourceId = kind === 'none' ? '' : resourceId
}

export function resetMcpUiDrawerBridgeForTests() {
  mcpUiDrawerState.kind = 'none'
  mcpUiDrawerState.resourceId = ''
  delete controllers.library
  delete controllers.gallery
  delete controllers.map
}

export function registerMcpUiDrawerController(route: McpUiDrawerRoute, controller: McpUiDrawerController): () => void {
  controllers[route] = controller
  const unregister = () => {
    if (controllers[route] === controller) {
      delete controllers[route]
    }
  }
  onScopeDispose(unregister)
  return unregister
}

export function routePathToDrawerRoute(path: string): McpUiDrawerRoute | null {
  if (path === '/library') return 'library'
  if (path === '/gallery') return 'gallery'
  if (path === '/map') return 'map'
  return null
}

export function getMcpUiDrawerController(route: McpUiDrawerRoute | null): McpUiDrawerController | null {
  if (!route) return null
  return controllers[route] ?? null
}

export function waitForMcpUiDrawerController(
  route: McpUiDrawerRoute,
  timeoutMs = 3000
): Promise<McpUiDrawerController | null> {
  const existing = controllers[route]
  if (existing) return Promise.resolve(existing)

  return new Promise(resolve => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const stop = watch(
      () => controllers[route],
      ctrl => {
        if (!ctrl || settled) return
        settled = true
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        stop()
        resolve(ctrl)
      }
    )
    timer = setTimeout(() => {
      if (settled) return
      settled = true
      timer = null
      stop()
      resolve(controllers[route] ?? null)
    }, timeoutMs)
  })
}
