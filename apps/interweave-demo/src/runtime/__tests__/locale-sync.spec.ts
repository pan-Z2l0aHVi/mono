import { describe, expect, it } from 'vite-plus/test'

import { ResourceKind } from '../../stubs/bindings'
import { createLibraryRuntime } from '../library'
import { createSettingsRuntime } from '../settings'

describe('interweave-demo bilingual runtime & web resource size', () => {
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

    const zhLake = zhItems.find(item => item.id === 'res-alpine-lake')
    expect(zhLake?.title).toBe('My Custom Lake Title')
    expect(zhLake?.tags.map(t => t.name)).toEqual(['山川自然', 'Custom Tag'])
  })
})
