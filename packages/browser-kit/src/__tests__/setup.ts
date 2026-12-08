import { http, HttpResponse } from 'msw'
import { setupWorker, type SetupWorker } from 'msw/browser'
import { afterAll, afterEach, beforeAll } from 'vite-plus/test'

import type { CapturedRequest } from './test-utils'

interface SharedMswEnv {
  worker: SetupWorker
  capturedRequests: CapturedRequest[]
  clearCapturedRequests: () => void
}

// 与 test-utils.ts 使用同一个 key：环境在这里创建，spec 通过 test-utils 读取。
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
    }
  }
}

/*
 * `setupFiles` 先于 spec 执行，环境在这里创建并挂到 globalThis，test-utils 只读取。
 * `??=` 保证同一环境里即使重复求值也只有一个 worker：MSW 3 禁止两个 worker 同时 start。
 */
const shared = ((globalThis as typeof globalThis & { [sharedKey]?: SharedMswEnv })[sharedKey] ??= createSharedMswEnv())

beforeAll(() => shared.worker.start({ quiet: true }))
afterEach(() => {
  shared.worker.resetHandlers()
  shared.clearCapturedRequests()
})
afterAll(() => shared.worker.stop())
