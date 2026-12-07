import { afterEach, describe, expect, it } from 'vite-plus/test'

import { capturedRequests, clearCapturedRequests } from '../../test-helper'

describe('test-helper MSW 捕获与兜底响应', () => {
  afterEach(() => {
    clearCapturedRequests()
  })

  it('未命中自定义 handler 的请求返回 { ok: true }，并按 JSON / 纯文本 / 空体解析请求体', async () => {
    const jsonRes = await fetch('/__test-helper-probe/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'click', count: 2 })
    })
    expect(await jsonRes.json()).toEqual({ ok: true })

    const textRes = await fetch('/__test-helper-probe/text', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'plain-payload'
    })
    expect(await textRes.json()).toEqual({ ok: true })

    const emptyRes = await fetch('/__test-helper-probe/empty', {
      method: 'GET'
    })
    expect(await emptyRes.json()).toEqual({ ok: true })

    expect(capturedRequests).toHaveLength(3)
    expect(capturedRequests[0]).toMatchObject({
      url: '/__test-helper-probe/json',
      method: 'POST',
      body: { event: 'click', count: 2 }
    })
    expect(capturedRequests[1]).toMatchObject({
      url: '/__test-helper-probe/text',
      method: 'POST',
      body: 'plain-payload'
    })
    expect(capturedRequests[2]).toMatchObject({
      url: '/__test-helper-probe/empty',
      method: 'GET',
      body: null
    })
  })
})
