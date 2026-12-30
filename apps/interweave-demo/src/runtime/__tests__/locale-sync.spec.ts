import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  ResourceKind,
  SourceType
} from '../../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { System } from '../../stubs/wails-runtime'
import { createLibraryRuntime, resetDemoLibraryState } from '../library'
import { createSettingsRuntime, disposeDemoEmbedListener, resetDemoSettingsState } from '../settings'

describe('interweave-demo bilingual runtime & web resource size', () => {
  afterEach(() => {
    resetDemoLibraryState()
    resetDemoSettingsState()
    vi.unstubAllGlobals()
  })

  it('uses null size_bytes for built-in webpage resources', async () => {
    const library = createLibraryRuntime()
    const items = await library.resources.list()
    const webItems = items.filter(item => item.kind === ResourceKind.ResourceKindWeb)
    expect(webItems.length).toBeGreaterThanOrEqual(4)
    for (const item of webItems) {
      expect(item.size_bytes).toBeNull()
    }
  })

  it('localizes settings presets, resource copy, and tags across locale switches while preserving custom edits', async () => {
    const settings = createSettingsRuntime()
    const library = createLibraryRuntime()

    const enSnap = await settings.update({ locale: 'en' })
    expect(enSnap.resolvedLocale).toBe('en')
    expect(enSnap.presets.map(p => p.label)).toEqual([
      'Blue',
      'Purple',
      'Pink',
      'Red',
      'Orange',
      'Yellow',
      'Green',
      'Gray'
    ])
    expect(enSnap.zoomPresets.map(p => p.label)).toEqual(['Compact', 'Standard', 'Comfortable', 'Large'])

    const enItems = await library.resources.list()
    const mcpGuide = enItems.find(item => item.id === 'res-mcp-guide')
    expect(mcpGuide?.title).toBe('Local MCP Server Setup & Tool Catalog')
    expect(mcpGuide?.tags.map(t => t.name)).toContain('MCP Ecosystem')
    expect(mcpGuide?.sources[0]?.media_url).toMatch(/samples\/mcp-integration\.en\.md$/)

    // Custom title edit & custom tag should survive locale switch
    await library.resources.updateTitle('res-alpine-lake', 'My Custom Lake Title')
    await library.resources.setTags('res-alpine-lake', ['Nature', 'Custom Tag'])

    const zhSnap = await settings.update({ locale: 'zh-CN' })
    expect(zhSnap.resolvedLocale).toBe('zh-CN')
    expect(zhSnap.zoomPresets.map(p => p.label)).toEqual(['高效', '标准', '舒适', '关怀'])

    const zhItems = await library.resources.list()
    const zhMcpGuide = zhItems.find(item => item.id === 'res-mcp-guide')
    expect(zhMcpGuide?.title).toBe('本地 MCP 服务接入与工具清单')
    expect(zhMcpGuide?.tags.map(t => t.name)).toContain('MCP 生态')
    expect(zhMcpGuide?.sources[0]?.media_url).toMatch(/samples\/mcp-integration\.md$/)

    const zhLake = zhItems.find(item => item.id === 'res-alpine-lake')
    expect(zhLake?.title).toBe('My Custom Lake Title')
    expect(zhLake?.tags.map(t => t.name)).toEqual(['山川自然', 'Custom Tag'])
  })

  it('aligns default MCP port with desktop production port 38415 and guards customized sources across locale switches', async () => {
    const settings = createSettingsRuntime()
    const snap = await settings.get()
    expect(snap.mcpPort).toBe(38415)

    await settings.update({ locale: 'zh-CN' })
    const library = createLibraryRuntime()
    const initialGuide = (await library.resources.list()).find(item => item.id === 'res-mcp-guide')
    const source = initialGuide?.sources[0]
    expect(source?.media_url).toMatch(/samples\/mcp-integration\.md$/)

    // No-op replaceResourceSource must not freeze locale sync
    await library.sources.replaceResourceSource(source!.id, source!.type, source!.location, false)
    await settings.update({ locale: 'en' })
    const enGuide = (await library.resources.list()).find(item => item.id === 'res-mcp-guide')
    expect(enGuide?.sources[0]?.media_url).toMatch(/samples\/mcp-integration\.en\.md$/)

    // Actual replaceResourceSource must freeze locale sync for that source
    await library.sources.replaceResourceSource(
      source!.id,
      SourceType.SourceTypeFile,
      '/Users/demo/custom-mcp.md',
      false
    )
    await settings.update({ locale: 'zh-CN' })
    const zhGuideAfterCustom = (await library.resources.list()).find(item => item.id === 'res-mcp-guide')
    expect(zhGuideAfterCustom?.sources[0]?.location).toBe('/Users/demo/custom-mcp.md')
    expect(zhGuideAfterCustom?.sources[0]?.media_url).toMatch(/samples\/mcp-integration\.en\.md$/)
  })

  it('recognizes both ?chrome=macos and ?chrome=mac in System.IsMac()', () => {
    vi.stubGlobal('window', { location: { search: '?chrome=macos' } })
    expect(System.IsMac()).toBe(true)

    vi.stubGlobal('window', { location: { search: '?chrome=mac' } })
    expect(System.IsMac()).toBe(true)

    vi.stubGlobal('window', { location: { search: '?chrome=windows' } })
    expect(System.IsMac()).toBe(false)
  })

  it('accepts parent postMessage updates, ignores foreign sources, and cleans up listeners cleanly', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const channel = new MessageChannel()
    const fakeParent = channel.port1
    const foreignSource = channel.port2
    try {
      const fakeWindow = {
        location: { search: '' },
        parent: fakeParent,
        addEventListener: vi.fn<(type: string, fn: (event: MessageEvent) => void) => void>((type, fn) => {
          if (type === 'message') listeners.add(fn)
        }),
        removeEventListener: vi.fn<(type: string, fn: (event: MessageEvent) => void) => void>((type, fn) => {
          if (type === 'message') listeners.delete(fn)
        })
      }
      vi.stubGlobal('window', fakeWindow)

      const settings = createSettingsRuntime()
      // Repeated calls must not duplicate listeners
      createSettingsRuntime()
      expect(listeners.size).toBe(1)

      const dispatch = (source: MessageEventSource | null, data: unknown) => {
        const event = new MessageEvent('message', { source, data })
        for (const fn of listeners) fn(event)
      }

      // Foreign source must be ignored
      dispatch(foreignSource, { type: 'interweave-demo:settings', theme: 'dark', lang: 'en' })
      expect((await settings.get()).appearance).not.toBe('dark')

      // Valid parent source updates appearance & locale
      dispatch(fakeParent, { type: 'interweave-demo:settings', theme: 'dark', lang: 'en' })
      const updated = await settings.get()
      expect(updated.appearance).toBe('dark')
      expect(updated.resolvedLocale).toBe('en')

      // Disposing removes listener and allows idempotent re-attachment
      disposeDemoEmbedListener()
      expect(listeners.size).toBe(0)
      createSettingsRuntime()
      expect(listeners.size).toBe(1)
    } finally {
      channel.port1.close()
      channel.port2.close()
    }
  })
})
