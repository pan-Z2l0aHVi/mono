import type { SetupWorker } from 'msw/browser'

export interface CapturedRequest {
  url: string
  body: unknown
  method: string
  timestamp: number
}

interface SharedMswEnv {
  worker: SetupWorker
  capturedRequests: CapturedRequest[]
  clearCapturedRequests: () => void
}

// 与 setup.ts 使用同一个 key：环境由 setup 创建，这里只读取。
const sharedKey = Symbol.for('@greypan/browser-kit/shared-msw-env')

const shared = (globalThis as typeof globalThis & { [sharedKey]?: SharedMswEnv })[sharedKey]
if (!shared) throw new Error('test-utils 必须在 setup.ts 创建 MSW 环境之后使用')

export const capturedRequests = shared.capturedRequests
export const clearCapturedRequests = shared.clearCapturedRequests
export const worker = shared.worker
