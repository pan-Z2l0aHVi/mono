import { describe, expect, it, vi } from 'vite-plus/test'

import { canUseDOM, isBrowserOrWorker } from '../env'
import { base64ToFile, downloadFile, fileToBase64, getImageInfo, isSameFileType, isValidBase64 } from '../file'
import { beaconTransport } from '../tracker/transport'

describe('browser-kit SSR / 纯 Node 环境安全', () => {
  it('在无 DOM 的 Node 环境中运行', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof self).toBe('undefined')
    expect(typeof document).toBe('undefined')
    expect(typeof FileReader).toBe('undefined')
    expect(canUseDOM()).toBe(false)
    expect(isBrowserOrWorker()).toBe(false)
  })

  it('canUseDOM 与 isBrowserOrWorker 在动态 stub 全局变量时实时反映环境', () => {
    try {
      // Worker 场景：无 window/document 但存在 self
      vi.stubGlobal('self', {})
      expect(canUseDOM()).toBe(false)
      expect(isBrowserOrWorker()).toBe(true)

      // 完整 DOM 场景
      vi.stubGlobal('window', {})
      vi.stubGlobal('document', {})
      expect(canUseDOM()).toBe(true)
      expect(isBrowserOrWorker()).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('isValidBase64 与 base64ToFile 在纯 Node 环境下正常工作', () => {
    const encoded = 'data:text/plain;base64,SGVsbG8='
    expect(isValidBase64(encoded)).toBe(true)
    expect(isValidBase64('SGVsbG8=')).toBe(true)
    expect(isValidBase64('not-valid!!!')).toBe(false)

    const file = base64ToFile(encoded, 'hello')
    expect(file.name).toBe('hello.plain')
    expect(file.type).toBe('text/plain')
    expect(file.size).toBe(5)
  })

  it('fileToBase64 在无 FileReader 环境下正确编码空 Blob、非 3 倍数长度与无 type 场景', async () => {
    const empty = new Blob([])
    expect(await fileToBase64(empty)).toBe('data:application/octet-stream;base64,')

    // 5 字节（非 3 的倍数），且无 type，验证不发生中间分块填充错位
    const bytes = new Uint8Array([72, 101, 108, 108, 111])
    const noType = new Blob([bytes])
    expect(await fileToBase64(noType)).toBe('data:application/octet-stream;base64,SGVsbG8=')

    const textBlob = new Blob(['Hi!'], { type: 'text/plain' })
    const dataUrl = await fileToBase64(textBlob)
    expect(dataUrl).toBe('data:text/plain;base64,SGkh')
    expect(isValidBase64(dataUrl)).toBe(true)
  })

  it('isSameFileType 在无 FileReader 环境下通过 Blob#slice().arrayBuffer() 校验魔数', async () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const jpgHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49])
    const f1 = new File([pngHeader], 'a.png', { type: 'image/png' })
    const f2 = new File([pngHeader], 'b.png', { type: 'image/png' })
    const f3 = new File([jpgHeader], 'c.jpg', { type: 'image/jpeg' })
    const empty = new File([], 'empty.bin')

    expect(await isSameFileType(f1, f2)).toBe(true)
    expect(await isSameFileType(f1, f3)).toBe(false)
    await expect(isSameFileType(f1, empty)).rejects.toThrow('File is empty or invalid.')
  })

  it('downloadFile 在无 DOM 环境下提前 no-op 且不抛错', async () => {
    await expect(downloadFile(new Blob(['ssr']), 'test.txt')).resolves.toBeUndefined()
    await expect(downloadFile('not-a-url')).resolves.toBeUndefined()
  })

  it('getImageInfo 在无 Image 环境下返回明确 rejected Promise', async () => {
    await expect(getImageInfo('https://example.com/a.png')).rejects.toThrow(/requires a browser environment/i)
  })

  it('beaconTransport 在无 window 环境下提前返回且不抛错', async () => {
    await expect(beaconTransport('https://example.com/collect', { events: [] })).resolves.toBeUndefined()
  })
})
