import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  resolveExtensionLogoUrl,
  type ExtensionCustomEvent,
  type ExtensionEvent,
  type ExtensionsRuntime,
  type ExtensionState
} from '@/services/extensions'
import {
  extractNormalizedExtension,
  findInactivePreviewExtension,
  resolvePreviewExtension,
  useExtensionsStore
} from '@/stores/extensions'

function makeExt(overrides: Partial<ExtensionState> & { id: string }): ExtensionState {
  const enabled = overrides.enabled ?? true
  return {
    manifest: {
      schemaVersion: 1,
      id: overrides.id,
      version: overrides.manifest?.version ?? '0.1.0',
      locales: overrides.manifest?.locales ?? {
        en: {
          name: overrides.id,
          description: 'desc'
        }
      },
      logo: overrides.manifest?.logo,
      connectivity: overrides.manifest?.connectivity ?? 'offline',
      frontend: overrides.manifest?.frontend ?? {
        preview: { entry: './frontend/dist/preview.js', fileExtensions: ['.txt', '.log', '.srt'] }
      }
    },
    source: overrides.source ?? 'builtin',
    installed: overrides.installed ?? enabled,
    enabled
  }
}

function makeRuntime(overrides: Partial<ExtensionsRuntime> = {}): ExtensionsRuntime {
  return {
    isAvailable: true,
    list: vi.fn<(...args: any[]) => any>(async () => []),
    setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
    installBuiltin: vi.fn<(...args: any[]) => any>(),
    checkUpdates: vi.fn<(...args: any[]) => any>(async () => []),
    updateBuiltin: vi.fn<(...args: any[]) => any>(),
    uninstall: vi.fn<(...args: any[]) => any>(async () => {}),
    chooseExtensionPackages: vi.fn<(...args: any[]) => any>(async () => []),
    importPackage: vi.fn<(...args: any[]) => any>(),
    invoke: vi.fn<(...args: any[]) => any>(),
    readResourceText: vi.fn<(...args: any[]) => any>(),
    writeResourceText: vi.fn<(...args: any[]) => any>(),
    onEvent: () => () => {},
    loadModule: vi.fn<(...args: any[]) => any>(),
    ...overrides
  }
}

describe('extractNormalizedExtension & resolvePreviewExtension & resolveExtensionLogoUrl', () => {
  it('normalizes file extensions to lowercase with leading dot', () => {
    expect(extractNormalizedExtension('/tmp/README.MD')).toBe('.md')
    expect(extractNormalizedExtension('C:\\docs\\Notes.TXT')).toBe('.txt')
    expect(extractNormalizedExtension('no-extension')).toBe('')
    expect(extractNormalizedExtension('.hidden')).toBe('')
  })

  it('ignores uninstalled or disabled extensions and non-matching file types', () => {
    const disabledList = [makeExt({ id: 'builtin.text-editor', installed: true, enabled: false })]
    expect(resolvePreviewExtension(disabledList, '/a/note.txt')).toBeNull()

    const uninstalledList = [makeExt({ id: 'builtin.text-editor', installed: false, enabled: true })]
    expect(resolvePreviewExtension(uninstalledList, '/a/note.txt')).toBeNull()

    const enabledList = [makeExt({ id: 'builtin.text-editor', installed: true, enabled: true })]
    expect(resolvePreviewExtension(enabledList, '/a/app.ts')).toBeNull()
    expect(resolvePreviewExtension(enabledList, '/a/readme.md')).toBeNull()
    expect(resolvePreviewExtension(enabledList, '/a/note.TXT')?.extension.manifest.id).toBe('builtin.text-editor')
    expect(resolvePreviewExtension(enabledList, '/a/app.log')?.extension.manifest.id).toBe('builtin.text-editor')
  })

  it('prefers third-party over builtin, then lexicographical id', () => {
    const list = [
      makeExt({ id: 'builtin.a', source: 'builtin', installed: true, enabled: true }),
      makeExt({ id: 'third.b', source: 'third-party', installed: true, enabled: true }),
      makeExt({ id: 'third.a', source: 'third-party', installed: true, enabled: true })
    ]
    expect(resolvePreviewExtension(list, 'doc.txt')?.extension.manifest.id).toBe('third.a')
  })

  it('findInactivePreviewExtension prefers disabled over not-installed and ignores enabled extensions', () => {
    const enabled = makeExt({ id: 'builtin.enabled', installed: true, enabled: true })
    const disabled = makeExt({ id: 'builtin.disabled', installed: true, enabled: false })
    const uninstalled = makeExt({ id: 'builtin.uninstalled', installed: false, enabled: false })

    expect(findInactivePreviewExtension([enabled], '/tmp/a.txt')).toBeNull()
    expect(findInactivePreviewExtension([uninstalled, disabled], '/tmp/a.txt')).toMatchObject({
      reason: 'disabled',
      extension: { manifest: { id: 'builtin.disabled' } }
    })
    expect(findInactivePreviewExtension([uninstalled], '/tmp/a.txt')).toMatchObject({
      reason: 'not-installed',
      extension: { manifest: { id: 'builtin.uninstalled' } }
    })
    expect(findInactivePreviewExtension([disabled, uninstalled], '/tmp/a.png')).toBeNull()
  })

  it('appends version query only to relative logo paths, allows https/restricted data URLs, and rejects http/unsafe logos', () => {
    expect(resolveExtensionLogoUrl('third.demo', './logo.svg', 'r1')).toBe(
      '/extensions-assets/third.demo/logo.svg?v=r1'
    )
    expect(resolveExtensionLogoUrl('third.demo', 'https://example.com/logo.png', 'r1')).toBe(
      'https://example.com/logo.png'
    )
    expect(resolveExtensionLogoUrl('third.demo', 'http://example.com/logo.png', 'r1')).toBeNull()
    expect(resolveExtensionLogoUrl('third.demo', 'data:image/svg+xml;base64,PHN2Zz4=', 'r1')).toBe(
      'data:image/svg+xml;base64,PHN2Zz4='
    )
    expect(resolveExtensionLogoUrl('third.demo', 'data:text/html,<script>alert(1)</script>', 'r1')).toBeNull()
    expect(resolveExtensionLogoUrl('third.demo', '../escape.svg', 'r1')).toBeNull()
  })
})

describe('useExtensionsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('loads extensions, toggles enabled state, and applies monotonic events', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const items = [makeExt({ id: 'builtin.text-editor', installed: true, enabled: false })]
    const setEnabledMock = vi.fn<(...args: any[]) => any>(async () => {})
    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => items.map(i => ({ ...i }))),
      setEnabled: setEnabledMock,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()

    await store.ensureLoaded()
    expect(store.items).toHaveLength(1)
    expect(store.items[0]?.enabled).toBe(false)

    await store.setEnabled('builtin.text-editor', true)
    expect(setEnabledMock).toHaveBeenCalledWith('builtin.text-editor', true)
    expect(store.items[0]?.enabled).toBe(true)

    // 较新 revision 生效，较旧 revision 被忽略
    listenerBox.current?.({
      action: 'enabled',
      revision: 5,
      payload: { id: 'builtin.text-editor', enabled: false }
    })
    expect(store.items[0]?.enabled).toBe(false)

    listenerBox.current?.({ action: 'enabled', revision: 3, payload: { id: 'builtin.text-editor', enabled: true } })
    expect(store.items[0]?.enabled).toBe(false)

    unbind()
  })

  it('tracks builtin install progress, ignores late progress events, and deduplicates local installed asset bump', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const uninstalledExt = makeExt({ id: 'builtin.text-editor', installed: false, enabled: false })
    const installedExt = makeExt({ id: 'builtin.text-editor', installed: true, enabled: true })
    let backendList: ExtensionState[] = [uninstalledExt]

    let resolveInstall: ((val: ExtensionState) => void) | null = null
    const installBuiltinMock = vi.fn<ExtensionsRuntime['installBuiltin']>(
      () =>
        new Promise<ExtensionState>(resolve => {
          resolveInstall = resolve
        })
    )

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => backendList.map(i => ({ ...i }))),
      installBuiltin: installBuiltinMock,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()

    expect(store.installedExtensions).toHaveLength(0)
    expect(store.uninstalledExtensions).toHaveLength(1)

    // 未开始安装时的乱序进度事件必须被忽略
    listenerBox.current?.({
      action: 'install_progress',
      revision: 0,
      payload: { id: 'builtin.text-editor', downloaded: 100, total: 1000, percent: 10 }
    })
    expect(store.installingProgressMap['builtin.text-editor']).toBeUndefined()

    // 开始安装：进入 installingIds，实时进度事件生效
    const installPromise = store.installBuiltin('builtin.text-editor')
    expect(store.installingIds.has('builtin.text-editor')).toBe(true)

    listenerBox.current?.({
      action: 'install_progress',
      revision: 0,
      payload: { id: 'builtin.text-editor', downloaded: 512, total: 1024, percent: 50 }
    })
    expect(store.installingProgressMap['builtin.text-editor']).toEqual({
      id: 'builtin.text-editor',
      downloaded: 512,
      total: 1024,
      percent: 50
    })

    // 完成安装：移入 installedExtensions、清理进度与 installingIds、递增资产版本
    backendList = [installedExt]
    resolveInstall!(installedExt)
    await installPromise

    expect(store.installingIds.has('builtin.text-editor')).toBe(false)
    expect(store.installingProgressMap['builtin.text-editor']).toBeUndefined()
    expect(store.installedExtensions).toHaveLength(1)
    expect(store.uninstalledExtensions).toHaveLength(0)
    const versionAfterLocal = store.assetVersionMap['builtin.text-editor']
    expect(versionAfterLocal).toBeTruthy()

    // 安装完成后晚到的 install_progress 事件不得复活进度条
    listenerBox.current?.({
      action: 'install_progress',
      revision: 0,
      payload: { id: 'builtin.text-editor', downloaded: 1024, total: 1024, percent: 100 }
    })
    expect(store.installingProgressMap['builtin.text-editor']).toBeUndefined()

    // 同一次本地安装紧随其后的 installed 事件不得二次递增资产版本
    listenerBox.current?.({
      action: 'installed',
      revision: 12,
      payload: { id: 'builtin.text-editor', installed: true, enabled: true }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['builtin.text-editor']).toBe(versionAfterLocal)

    // 外部窗口触发的 installed 事件应递增资产版本
    listenerBox.current?.({
      action: 'installed',
      revision: 13,
      payload: { id: 'builtin.text-editor', installed: true, enabled: true }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['builtin.text-editor']).not.toBe(versionAfterLocal)

    unbind()
  })

  it('uninstall refreshes list without bumping assetVersionMap or clearing dirtyExtensionIds', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const installedExt = makeExt({ id: 'builtin.text-editor', installed: true, enabled: true })
    const uninstalledExt = makeExt({ id: 'builtin.text-editor', installed: false, enabled: false })
    let backendList: ExtensionState[] = [installedExt]

    const uninstallMock = vi.fn<ExtensionsRuntime['uninstall']>(async () => {
      backendList = [uninstalledExt]
    })

    const listMock = vi.fn<(...args: any[]) => any>(async () => backendList.map(i => ({ ...i })))
    const rt = makeRuntime({
      list: listMock,
      uninstall: uninstallMock,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()

    store.markExtensionDirty('builtin.text-editor', true)
    const versionBefore = store.assetVersionMap['builtin.text-editor']

    await store.uninstall('builtin.text-editor')
    expect(uninstallMock).toHaveBeenCalledWith('builtin.text-editor')
    expect(store.uninstallingIds.has('builtin.text-editor')).toBe(false)
    expect(store.items[0]?.installed).toBe(false)
    expect(store.items[0]?.enabled).toBe(false)

    // 后端广播 uninstalled 事件：必须触发列表刷新、保留 dirty 标记且不得 bump 资产版本
    const listCallsBeforeEvent = listMock.mock.calls.length
    listenerBox.current?.({
      action: 'uninstalled',
      revision: 25,
      payload: { id: 'builtin.text-editor', source: 'builtin' }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(listMock).toHaveBeenCalledTimes(listCallsBeforeEvent + 1)
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(true)
    expect(store.assetVersionMap['builtin.text-editor']).toBe(versionBefore)

    unbind()
  })

  it('drops stale out-of-order refresh() responses via monotonic refreshSeq', async () => {
    let resolveFirst: ((list: ExtensionState[]) => void) | null = null
    let resolveSecond: ((list: ExtensionState[]) => void) | null = null
    const listMock = vi
      .fn<ExtensionsRuntime['list']>()
      .mockImplementationOnce(
        () =>
          new Promise<ExtensionState[]>(resolve => {
            resolveFirst = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<ExtensionState[]>(resolve => {
            resolveSecond = resolve
          })
      )

    const store = useExtensionsStore()
    store.setRuntimeForTest(makeRuntime({ list: listMock }))

    const first = store.refresh()
    const second = store.refresh()

    // 第二次请求先返回（新状态：已安装）
    resolveSecond!([makeExt({ id: 'builtin.text-editor', installed: true, enabled: true })])
    await second
    expect(store.items[0]?.installed).toBe(true)

    // 第一次请求后返回（旧状态：未安装）必须被丢弃
    resolveFirst!([makeExt({ id: 'builtin.text-editor', installed: false, enabled: false })])
    await first
    expect(store.items[0]?.installed).toBe(true)
  })

  it('imports packages, clears dirty state, bumps asset version once across local return + event, and leaves conflict untouched', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const existingThird = makeExt({
      id: 'third.demo',
      source: 'third-party',
      installed: true,
      enabled: false,
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        version: '1.0.0',
        locales: { en: { name: 'Demo', description: 'v1' } },
        connectivity: 'offline'
      }
    })
    const overwrittenThird = makeExt({
      id: 'third.demo',
      source: 'third-party',
      installed: true,
      enabled: true,
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        version: '1.0.0',
        locales: { en: { name: 'Demo', description: 'v1-patched' } },
        connectivity: 'offline'
      }
    })
    let backendList: ExtensionState[] = [existingThird]

    const importPackageMock = vi
      .fn<ExtensionsRuntime['importPackage']>()
      .mockResolvedValueOnce({
        status: 'conflict',
        existing: existingThird,
        incoming: overwrittenThird.manifest
      })
      .mockImplementationOnce(async () => {
        backendList = [overwrittenThird]
        return {
          status: 'imported',
          extension: overwrittenThird,
          overwritten: true
        }
      })

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => backendList.map(i => ({ ...i }))),
      importPackage: importPackageMock,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()

    store.markExtensionDirty('third.demo', true)

    // 1. 冲突返回不改本地列表、不清脏、不递增资产版本
    const conflict = await store.importPackage('/tmp/demo.zip', false)
    expect(conflict.status).toBe('conflict')
    expect(store.items[0]?.enabled).toBe(false)
    expect(store.isExtensionDirty('third.demo')).toBe(true)
    expect(store.assetVersionMap['third.demo']).toBeUndefined()

    // 2. 确认覆盖后更新列表为启用、清脏、递增资产版本
    const imported = await store.importPackage('/tmp/demo.zip', true, 'third.demo')
    expect(imported.status).toBe('imported')
    expect(store.items[0]?.enabled).toBe(true)
    expect(store.items[0]?.manifest.locales.en?.description).toBe('v1-patched')
    expect(store.isExtensionDirty('third.demo')).toBe(false)
    const versionAfterLocal = store.assetVersionMap['third.demo']
    expect(versionAfterLocal).toBeTruthy()
    expect(store.getAssetVersion('third.demo', '1.0.0')).toBe(`1.0.0-${versionAfterLocal}`)

    // 3. 紧随其后的同一次 imported 事件不得二次递增资产版本（避免双重载）
    listenerBox.current?.({
      action: 'imported',
      revision: 10,
      payload: { id: 'third.demo', overwritten: true, enabled: true }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['third.demo']).toBe(versionAfterLocal)

    // 4. 外部窗口触发的 imported 事件：等待 refresh 完成后再递增资产版本
    listenerBox.current?.({
      action: 'imported',
      revision: 11,
      payload: { id: 'third.demo', overwritten: true, enabled: true }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['third.demo']).not.toBe(versionAfterLocal)

    unbind()
  })

  it('expires stale local import dedupe token so later external imported events still bump asset version', async () => {
    vi.useFakeTimers()
    try {
      const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
      const ext = makeExt({
        id: 'third.stale',
        source: 'third-party',
        installed: true,
        enabled: true,
        manifest: {
          schemaVersion: 1,
          id: 'third.stale',
          version: '1.0.0',
          locales: { en: { name: 'Stale', description: 'v1' } },
          connectivity: 'offline'
        }
      })

      const rt = makeRuntime({
        list: vi.fn<(...args: any[]) => any>(async () => [{ ...ext }]),
        importPackage: vi.fn<ExtensionsRuntime['importPackage']>(async () => ({
          status: 'imported',
          extension: ext,
          overwritten: false
        })),
        onEvent: listener => {
          listenerBox.current = listener
          return () => {
            listenerBox.current = null
          }
        }
      })

      const store = useExtensionsStore()
      store.setRuntimeForTest(rt)
      const unbind = store.bindEvents()
      await store.ensureLoaded()

      await store.importPackage('/tmp/stale.zip', false)
      const versionAfterLocal = store.assetVersionMap['third.stale']
      expect(versionAfterLocal).toBeTruthy()

      // Simulate dropped local imported event: advance past dedupe TTL
      vi.advanceTimersByTime(11_000)

      // Later external imported event must not be suppressed
      listenerBox.current?.({
        action: 'imported',
        revision: 20,
        payload: { id: 'third.stale', overwritten: true, enabled: true }
      })
      await Promise.resolve()
      await Promise.resolve()
      expect(store.assetVersionMap['third.stale']).not.toBe(versionAfterLocal)

      unbind()
    } finally {
      vi.useRealTimers()
    }
  })

  it('tracks available updates with equality guard, pairs update progress by phase, and clears on updated/uninstalled', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const v1 = makeExt({
      id: 'builtin.text-editor',
      source: 'builtin',
      installed: true,
      enabled: false,
      manifest: {
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.1.0',
        locales: { 'zh-CN': { name: '纯文本编辑', description: 'desc' } },
        connectivity: 'offline'
      }
    })
    const v2 = makeExt({
      id: 'builtin.text-editor',
      source: 'builtin',
      installed: true,
      enabled: false,
      manifest: {
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.2.0',
        locales: { 'zh-CN': { name: '纯文本编辑', description: 'desc' } },
        connectivity: 'offline'
      }
    })

    let resolveCheck!: (val: any[]) => void
    const checkUpdates = vi.fn<() => Promise<any[]>>(
      () =>
        new Promise(resolve => {
          resolveCheck = resolve
        })
    )
    let resolveUpdate!: (val: any) => void
    const updateBuiltin = vi.fn<() => Promise<any>>(
      () =>
        new Promise(resolve => {
          resolveUpdate = resolve
        })
    )

    const rt = makeRuntime({
      list: vi.fn<() => Promise<ExtensionState[]>>(async () => [v1]),
      checkUpdates,
      updateBuiltin,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()

    // 同一快照下的并发 checkUpdates 复用同一个 promise
    const p1 = store.checkUpdates()
    const p2 = store.checkUpdates()
    expect(checkUpdates).toHaveBeenCalledTimes(1)
    resolveCheck([
      {
        id: 'builtin.text-editor',
        currentVersion: '0.1.0',
        latestVersion: '0.2.0',
        hasUpdate: true,
        source: 'r2'
      },
      // 版本不匹配的陈旧结果必须被等值守卫过滤
      {
        id: 'builtin.other',
        currentVersion: '0.1.0',
        latestVersion: '0.2.0',
        hasUpdate: true
      }
    ])
    await Promise.all([p1, p2])
    expect(store.hasAvailableUpdate('builtin.text-editor')).toBe(true)
    expect(store.hasAvailableUpdate('builtin.other')).toBe(false)

    // 更新中：phase='update' 进度即使在已安装态下也不能被丢弃；phase='install' 尾包必须被忽略
    const updatePromise = store.updateBuiltin('builtin.text-editor')
    listenerBox.current?.({
      action: 'install_progress',
      revision: 0,
      payload: { id: 'builtin.text-editor', downloaded: 50, total: 100, percent: 50, phase: 'update' }
    })
    expect(store.installingProgressMap['builtin.text-editor']?.percent).toBe(50)

    listenerBox.current?.({
      action: 'install_progress',
      revision: 0,
      payload: { id: 'builtin.text-editor', downloaded: 99, total: 100, percent: 99, phase: 'install' }
    })
    expect(store.installingProgressMap['builtin.text-editor']?.percent).toBe(50)

    resolveUpdate({ extension: v2, updated: true, previousVersion: '0.1.0' })
    const res = await updatePromise
    expect(res.updated).toBe(true)
    expect(store.hasAvailableUpdate('builtin.text-editor')).toBe(false)
    expect(store.items[0]?.manifest.version).toBe('0.2.0')
    expect(store.items[0]?.enabled).toBe(false)
    expect(store.assetVersionMap['builtin.text-editor']).toBeTruthy()
    expect(store.updatingIds.has('builtin.text-editor')).toBe(false)

    // 外部 updated 事件清理 availableUpdates
    store.availableUpdates = {
      'builtin.text-editor': {
        id: 'builtin.text-editor',
        currentVersion: '0.2.0',
        latestVersion: '0.3.0',
        hasUpdate: true
      }
    }
    listenerBox.current?.({
      action: 'updated',
      revision: 30,
      payload: { id: 'builtin.text-editor', version: '0.3.0' }
    })
    await Promise.resolve()
    expect(store.hasAvailableUpdate('builtin.text-editor')).toBe(false)

    // uninstalled 事件清理 availableUpdates
    store.availableUpdates = {
      'builtin.text-editor': {
        id: 'builtin.text-editor',
        currentVersion: '0.2.0',
        latestVersion: '0.3.0',
        hasUpdate: true
      }
    }
    listenerBox.current?.({
      action: 'uninstalled',
      revision: 31,
      payload: { id: 'builtin.text-editor', source: 'builtin' }
    })
    await Promise.resolve()
    expect(store.hasAvailableUpdate('builtin.text-editor')).toBe(false)

    unbind()
  })

  it('bypasses inflight check on force=true, dedupes local updated event, and does not suppress external events on updated=false', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const v1 = makeExt({
      id: 'builtin.text-editor',
      source: 'builtin',
      installed: true,
      enabled: true,
      manifest: {
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.1.0',
        locales: { 'zh-CN': { name: '纯文本编辑', description: 'desc' } },
        connectivity: 'offline'
      }
    })
    const v2 = makeExt({
      ...v1,
      id: 'builtin.text-editor',
      manifest: { ...v1.manifest, version: '0.2.0' }
    })

    const resolvers: Array<(val: any[]) => void> = []
    const checkUpdates = vi.fn<() => Promise<any[]>>(
      () =>
        new Promise(resolve => {
          resolvers.push(resolve)
        })
    )
    const updateBuiltin = vi
      .fn<() => Promise<any>>()
      .mockResolvedValueOnce({ extension: v1, updated: false, previousVersion: '0.1.0' })
      .mockResolvedValueOnce({ extension: v2, updated: true, previousVersion: '0.1.0' })

    const rt = makeRuntime({
      list: vi.fn<() => Promise<ExtensionState[]>>(async () => [v1]),
      checkUpdates,
      updateBuiltin,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()

    // force=true 必须绕过进行中的检查请求，且后发的请求结果生效
    const p1 = store.checkUpdates()
    const p2 = store.checkUpdates({ force: true })
    expect(checkUpdates).toHaveBeenCalledTimes(2)
    resolvers[1]!([{ id: 'builtin.text-editor', currentVersion: '0.1.0', latestVersion: '0.2.0', hasUpdate: true }])
    await p2
    resolvers[0]!([])
    await p1
    expect(store.hasAvailableUpdate('builtin.text-editor')).toBe(true)

    // updated=false 不递增 assetVersionMap，且不会抑制随后到达的外部 updated 事件
    await store.updateBuiltin('builtin.text-editor')
    expect(store.assetVersionMap['builtin.text-editor']).toBeUndefined()
    listenerBox.current?.({
      action: 'updated',
      revision: 10,
      payload: { id: 'builtin.text-editor', version: '0.2.0' }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['builtin.text-editor']).toBeTruthy()

    // 本地 updated=true 后紧随的同 id updated 事件会被去重，不重复 bump
    const beforeLocal = store.assetVersionMap['builtin.text-editor']
    await store.updateBuiltin('builtin.text-editor')
    const afterLocal = store.assetVersionMap['builtin.text-editor']
    expect(afterLocal).not.toBe(beforeLocal)
    listenerBox.current?.({
      action: 'updated',
      revision: 11,
      payload: { id: 'builtin.text-editor', version: '0.2.0' }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['builtin.text-editor']).toBe(afterLocal)

    unbind()
  })

  it('dispatches extensions:custom-event only to matching subscribers without calling list(), while unknown extensions:event still refreshes', async () => {
    const eventListenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const customListenerBox: { current: ((event: ExtensionCustomEvent) => void) | null } = { current: null }
    const listMock = vi.fn<(...args: any[]) => any>(async () => [
      makeExt({ id: 'third.a', installed: true, enabled: true })
    ])
    const rt = makeRuntime({
      list: listMock,
      onEvent: listener => {
        eventListenerBox.current = listener
        return () => {
          eventListenerBox.current = null
        }
      },
      onCustomEvent: listener => {
        customListenerBox.current = listener
        return () => {
          customListenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()
    expect(listMock).toHaveBeenCalledTimes(1)

    const handlerA = vi.fn<(event: ExtensionCustomEvent) => void>()
    const handlerB = vi.fn<(event: ExtensionCustomEvent) => void>()
    const offA = store.subscribeCustomEvent('third.a', handlerA)
    const offB = store.subscribeCustomEvent('third.b', handlerB)

    customListenerBox.current?.({
      extensionId: 'third.a',
      event: 'rss:progress',
      payload: { done: 3, total: 10 }
    })

    expect(handlerA).toHaveBeenCalledTimes(1)
    expect(handlerA).toHaveBeenCalledWith({
      extensionId: 'third.a',
      event: 'rss:progress',
      payload: { done: 3, total: 10 }
    })
    expect(handlerB).not.toHaveBeenCalled()
    expect(listMock).toHaveBeenCalledTimes(1)

    offA()
    customListenerBox.current?.({ extensionId: 'third.a', event: 'rss:progress', payload: { done: 4 } })
    expect(handlerA).toHaveBeenCalledTimes(1)
    expect(listMock).toHaveBeenCalledTimes(1)

    // 既有行为：extensions:event 未知 action 仍触发全量 refresh
    eventListenerBox.current?.({ action: 'unknown_action', revision: 99, payload: {} })
    await Promise.resolve()
    await Promise.resolve()
    expect(listMock).toHaveBeenCalledTimes(2)

    offB()
    unbind()
  })
})
