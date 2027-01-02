// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineLocal } from '@greypan/browser-kit'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { SourceType } from '../../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import {
  createExtensionsRuntime,
  DEMO_EXTENSIONS_STORAGE_KEY,
  resetDemoExtensionsState,
  resolveExtensionModuleUrl
} from '../extensions'
import { createLibraryRuntime, resetDemoLibraryState } from '../library'
import { createSettingsRuntime, resetDemoSettingsState } from '../settings'

async function readBuiltinManifestFixture(dirName: 'code-editor' | 'rich-text-editor'): Promise<{
  id: string
  version: string
  logo: string
}> {
  const packageDir = process.cwd().endsWith(`${path.sep}interweave-demo`)
    ? process.cwd()
    : path.resolve(process.cwd(), 'apps/interweave-demo')
  const raw = readFileSync(path.resolve(packageDir, '../interweave/extensions', dirName, 'manifest.json'), 'utf8')
  return JSON.parse(raw) as { id: string; version: string; logo: string }
}

afterEach(() => {
  resetDemoExtensionsState()
  resetDemoLibraryState()
  resetDemoSettingsState()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('demo extensions runtime', () => {
  it('lists the real builtin catalog from apps/interweave/extensions manifests without mocks', async () => {
    const runtime = createExtensionsRuntime()
    const states = await runtime.list()

    expect(runtime.isAvailable).toBe(true)
    expect(states.map(state => state.manifest.id)).toEqual(['builtin.code-editor', 'builtin.rich-text-editor'])

    for (const state of states) {
      expect(state.source).toBe('builtin')
      expect(state.installed).toBe(false)
      expect(state.enabled).toBe(false)
      expect(state.manifest.logo).toBe('./logo.svg')
      expect(state.manifest.frontend?.preview?.entry).toBe('dist/index.mjs')
    }

    const editorFixture = await readBuiltinManifestFixture('code-editor')
    const richTextFixture = await readBuiltinManifestFixture('rich-text-editor')
    const codeEditor = states.find(state => state.manifest.id === editorFixture.id)
    const richTextEditor = states.find(state => state.manifest.id === richTextFixture.id)

    expect(codeEditor?.manifest.version).toBe(editorFixture.version)
    expect(richTextEditor?.manifest.version).toBe(richTextFixture.version)
    expect(codeEditor?.manifest.frontend?.preview?.fileExtensions).toContain('.ts')
    expect(richTextEditor?.manifest.frontend?.preview?.fileExtensions).toEqual(['.md'])
  })

  it('resolves relative extension module URLs against document.baseURI when BASE_URL is "./"', async () => {
    vi.stubEnv('BASE_URL', './')
    try {
      const runtime = createExtensionsRuntime()
      const expected = new URL('./extensions-assets/builtin.code-editor/dist/index.mjs?v=0.1.0', document.baseURI).href
      expect(resolveExtensionModuleUrl('./extensions-assets/builtin.code-editor/dist/index.mjs?v=0.1.0')).toBe(expected)
      expect(expected).toMatch(/^https?:\/\/.+\/extensions-assets\/builtin\.code-editor\/dist\/index\.mjs\?v=0\.1\.0$/)
      await expect(runtime.loadModule('builtin.code-editor', 'dist/index.mjs', '0.1.0')).rejects.toThrow(
        /Received protocol 'http:'/i
      )
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('installs, toggles enabled, persists across reloads, and uninstalls while keeping catalog entries', async () => {
    let runtime = createExtensionsRuntime()
    const installed = await runtime.installBuiltin('builtin.code-editor')
    expect(installed).toMatchObject({ source: 'builtin', installed: true, enabled: true })

    resetDemoExtensionsState()
    runtime = createExtensionsRuntime()
    let items = await runtime.list()
    let codeEditor = items.find(item => item.manifest.id === 'builtin.code-editor')
    const richTextEditor = items.find(item => item.manifest.id === 'builtin.rich-text-editor')
    expect(codeEditor).toMatchObject({ installed: true, enabled: true })
    expect(richTextEditor).toMatchObject({ installed: false, enabled: false })

    await runtime.setEnabled('builtin.code-editor', false)
    resetDemoExtensionsState()
    runtime = createExtensionsRuntime()
    items = await runtime.list()
    codeEditor = items.find(item => item.manifest.id === 'builtin.code-editor')
    expect(codeEditor).toMatchObject({ installed: true, enabled: false })

    await runtime.setEnabled('builtin.code-editor', true)
    items = await runtime.list()
    expect(items.find(item => item.manifest.id === 'builtin.code-editor')).toMatchObject({
      installed: true,
      enabled: true
    })

    await runtime.uninstall('builtin.code-editor')
    resetDemoExtensionsState()
    runtime = createExtensionsRuntime()
    items = await runtime.list()
    expect(items.map(item => item.manifest.id)).toEqual(['builtin.code-editor', 'builtin.rich-text-editor'])
    expect(items.find(item => item.manifest.id === 'builtin.code-editor')).toMatchObject({
      installed: false,
      enabled: false
    })

    const reinstalled = await runtime.installBuiltin('builtin.code-editor')
    expect(reinstalled).toMatchObject({ installed: true, enabled: true })
  })

  it('rejects invalid lifecycle operations with explicit errors', async () => {
    const runtime = createExtensionsRuntime()

    await expect(runtime.setEnabled('builtin.code-editor', true)).rejects.toThrow(/尚未安装/)
    await expect(runtime.setEnabled('builtin.unknown', true)).rejects.toThrow(/未知扩展：builtin\.unknown/)
    await expect(runtime.installBuiltin('builtin.unknown')).rejects.toThrow(/未知扩展：builtin\.unknown/)
    await expect(runtime.uninstall('builtin.unknown')).rejects.toThrow(/未知扩展：builtin\.unknown/)
    await expect(runtime.updateBuiltin('builtin.unknown')).rejects.toThrow(/未知扩展：builtin\.unknown/)
  })

  it('reports builtin extensions as up to date and exposes no-op event subscription', async () => {
    const runtime = createExtensionsRuntime()

    expect(await runtime.checkUpdates()).toEqual([])

    const installed = await runtime.installBuiltin('builtin.rich-text-editor')
    const result = await runtime.updateBuiltin('builtin.rich-text-editor')
    expect(result.updated).toBe(false)
    expect(result.previousVersion).toBe(installed.manifest.version)
    expect(result.extension.manifest.id).toBe('builtin.rich-text-editor')
    expect(result.extension.installed).toBe(true)

    const listener = vi.fn<() => void>()
    const unsubscribe = runtime.onEvent(listener)
    expect(typeof unsubscribe).toBe('function')
    expect(() => unsubscribe()).not.toThrow()
    expect(listener).not.toHaveBeenCalled()
  })

  it('rejects desktop-only import and invoke capabilities with explicit demo messages', async () => {
    const runtime = createExtensionsRuntime()

    await expect(runtime.chooseExtensionPackages()).rejects.toThrow(/演示环境不支持导入第三方扩展包，请使用桌面版/)
    await expect(runtime.importPackage('/tmp/demo-ext.zip')).rejects.toThrow(
      /演示环境不支持导入第三方扩展包，请使用桌面版/
    )
    await expect(runtime.invoke('builtin.code-editor', 'demo-action')).rejects.toThrow(/演示环境不支持调用扩展后端能力/)
  })

  it('reads demo sample text over HTTP and tracks in-memory edits with revision conflicts', async () => {
    await createSettingsRuntime().update({ locale: 'zh-CN' })
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async _input => {
      return {
        ok: true,
        status: 200,
        text: async () => '\uFEFF# Title\r\n\r\nBody'
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    const runtime = createExtensionsRuntime()

    const doc = await runtime.readResourceText('res-mcp-guide', 'src-mcp-guide')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(new URL('./samples/mcp-integration.md', window.location.href).href)
    expect(doc).toEqual({
      content: '# Title\n\nBody',
      revision: expect.any(String),
      lineEnding: '\r\n',
      hasBOM: true,
      readOnly: false
    })

    const cached = await runtime.readResourceText('res-mcp-guide', 'src-mcp-guide')
    expect(cached.revision).toBe(doc.revision)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const written = await runtime.writeResourceText({
      resourceId: 'res-mcp-guide',
      sourceId: 'src-mcp-guide',
      content: 'Updated\r\nLine',
      revision: doc.revision,
      lineEnding: '\r\n',
      hasBOM: true
    })
    expect(written.revision).not.toBe(doc.revision)
    expect(written.sizeBytes).toBe(3 + new TextEncoder().encode('Updated\r\nLine').byteLength)

    const afterWrite = await runtime.readResourceText('res-mcp-guide', 'src-mcp-guide')
    expect(afterWrite).toEqual({
      content: 'Updated\nLine',
      revision: written.revision,
      lineEnding: '\r\n',
      hasBOM: true,
      readOnly: false
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await expect(
      runtime.writeResourceText({
        resourceId: 'res-mcp-guide',
        sourceId: 'src-mcp-guide',
        content: 'stale',
        revision: doc.revision
      })
    ).rejects.toThrow(/EXTENSION_REVISION_CONFLICT/)
  })

  it('reports clear errors for unreadable demo text sources', async () => {
    const runtime = createExtensionsRuntime()

    await expect(runtime.readResourceText('res-does-not-exist', 'src-x')).rejects.toThrow(/演示环境无法读取文本/)

    const library = createLibraryRuntime()
    const created = await library.resources.create({
      kind: SourceType.SourceTypeFile,
      location: '/Users/demo/Projects/interweave/new-note.md'
    })
    await expect(runtime.readResourceText(created.id, created.sources[0]!.id)).rejects.toThrow(/内置示例文本资源/)
  })

  it('ignores malformed or unknown persisted state and keeps session state consistent when storage writes are blocked', async () => {
    window.localStorage.setItem(DEMO_EXTENSIONS_STORAGE_KEY, '{not-json')
    let runtime = createExtensionsRuntime()
    let items = await runtime.list()
    expect(items.every(item => !item.installed && !item.enabled)).toBe(true)

    resetDemoExtensionsState()
    defineLocal('interweave-demo').set('extensions-state', {
      'builtin.code-editor': { installed: true, enabled: 'yes' },
      'unknown.extension': { installed: true, enabled: true }
    })
    runtime = createExtensionsRuntime()
    items = await runtime.list()
    expect(items.find(item => item.manifest.id === 'builtin.code-editor')).toMatchObject({
      installed: true,
      enabled: false
    })
    expect(items.some(item => item.manifest.id === 'unknown.extension')).toBe(false)

    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    try {
      resetDemoExtensionsState()
      runtime = createExtensionsRuntime()
      const installed = await runtime.installBuiltin('builtin.code-editor')
      expect(installed.installed).toBe(true)
      // 存储被阻断时本次会话内存态保持一致，list/setEnabled 可继续工作。
      const reloaded = await runtime.list()
      expect(reloaded.find(item => item.manifest.id === 'builtin.code-editor')).toMatchObject({
        installed: true,
        enabled: true
      })
      await runtime.setEnabled('builtin.code-editor', false)
      expect((await runtime.list()).find(item => item.manifest.id === 'builtin.code-editor')).toMatchObject({
        installed: true,
        enabled: false
      })
    } finally {
      getItemSpy.mockRestore()
      setItemSpy.mockRestore()
    }
  })
})
