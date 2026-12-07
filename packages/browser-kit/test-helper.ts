import { http, HttpResponse } from 'msw'
import { setupWorker, type SetupWorker } from 'msw/browser'
import { afterAll, afterEach, beforeAll } from 'vite-plus/test'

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
  hooksRegistered: boolean
}

const sharedKey = Symbol.for('@greypan/browser-kit/shared-msw-env')

/** 请求体可能是任意类型；JSON 解析失败时退回原始文本，无体请求返回 null。 */
async function readBody(request: Request): Promise<unknown> {
  const text = await request.text()
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

function createSharedMswEnv(): SharedMswEnv {
  const capturedRequests: CapturedRequest[] = []
  const worker = setupWorker(
    http.all('*', async ({ request }) => {
      capturedRequests.push({
        url: new URL(request.url).pathname,
        body: await readBody(request),
        method: request.method,
        timestamp: Date.now()
      })
      return HttpResponse.json({ ok: true })
    })
  )

  return {
    worker,
    capturedRequests,
    clearCapturedRequests: () => {
      capturedRequests.length = 0
    },
    hooksRegistered: false
  }
}

/*
 * setupFiles 由 Vitest 以带 `?import&browserv` 的 URL 载入，与 spec 里 `../../../test-helper`
 * 解析出的模块是两个实例；同一个 spec 文件因此会执行两遍本模块。MSW 3 的 WebSocket 拦截器
 * 禁止两个 worker 同时生效（第二个 start 会抛 "already replaced"），而两份 worker 还会
 * 各注册一套捕获 handler。所以 env 与 hook 注册都挂到 globalThis，只保留一份。
 */
const shared = ((globalThis as typeof globalThis & { [sharedKey]?: SharedMswEnv })[sharedKey] ??= createSharedMswEnv())

if (!shared.hooksRegistered) {
  shared.hooksRegistered = true
  beforeAll(() => shared.worker.start({ quiet: true }))
  afterEach(() => {
    shared.worker.resetHandlers()
    shared.clearCapturedRequests()
  })
  afterAll(() => shared.worker.stop())
}

export const capturedRequests = shared.capturedRequests
export const clearCapturedRequests = shared.clearCapturedRequests
export const worker = shared.worker
