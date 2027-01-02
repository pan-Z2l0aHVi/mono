import { describe, expect, it } from 'vite-plus/test'

import { UIFilterCommandDTO } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { isPreviewRevokedEvent, isSourceAvailabilityEvent, isUIFilterCommandEvent } from '../types'

describe('isSourceAvailabilityEvent（事件载荷守卫）', () => {
  it('接受完整载荷，size_bytes 缺省也接受', () => {
    expect(
      isSourceAvailabilityEvent({
        source_id: 's1',
        resource_id: 'r1',
        type: 'file',
        available: false,
        size_bytes: 128,
        changed_at: 200
      })
    ).toBe(true)
    expect(
      isSourceAvailabilityEvent({
        source_id: 's1',
        resource_id: 'r1',
        type: 'file',
        available: true,
        changed_at: 200
      })
    ).toBe(true)
  })

  it('拒绝 null、数组、字符串与缺字段载荷', () => {
    expect(isSourceAvailabilityEvent(null)).toBe(false)
    expect(isSourceAvailabilityEvent(undefined)).toBe(false)
    expect(isSourceAvailabilityEvent('source-availability')).toBe(false)
    expect(isSourceAvailabilityEvent([])).toBe(false)
    expect(isSourceAvailabilityEvent({})).toBe(false)
    expect(
      isSourceAvailabilityEvent({
        resource_id: 'r1',
        type: 'file',
        available: true,
        changed_at: 200
      })
    ).toBe(false)
  })

  it('拒绝字段类型错误：available 非布尔、changed_at 缺数值、size_bytes 非数字', () => {
    const base = { source_id: 's1', resource_id: 'r1', type: 'file', available: true, changed_at: 200 }
    expect(isSourceAvailabilityEvent({ ...base, available: 'true' })).toBe(false)
    expect(isSourceAvailabilityEvent({ ...base, changed_at: undefined })).toBe(false)
    expect(isSourceAvailabilityEvent({ ...base, source_id: '' })).toBe(false)
    expect(isSourceAvailabilityEvent({ ...base, size_bytes: '128' })).toBe(false)
  })
})

describe('isPreviewRevokedEvent（预览驱逐载荷守卫）', () => {
  it('接受非空 token 列表，拒绝畸形载荷', () => {
    expect(isPreviewRevokedEvent(['token-a', 'token-b'])).toBe(true)
    expect(isPreviewRevokedEvent([])).toBe(true)
    expect(isPreviewRevokedEvent(null)).toBe(false)
    expect(isPreviewRevokedEvent('token-a')).toBe(false)
    expect(isPreviewRevokedEvent([1])).toBe(false)
    expect(isPreviewRevokedEvent([''])).toBe(false)
  })
})

describe('isUIFilterCommandEvent（MCP UI 控制指令载荷守卫）', () => {
  const header = { windowGeneration: 1, commandSeq: 2, source: 'mcp' }

  it('接受 5 类合法指令载荷（含 Wails UIFilterCommandDTO.createFrom 反序列化产物）', () => {
    expect(
      isUIFilterCommandEvent(
        UIFilterCommandDTO.createFrom({
          ...header,
          action: 'apply',
          targetView: 'library',
          criteria: { query: 'design' }
        })
      )
    ).toBe(true)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'gallery', criteria: null })).toBe(true)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'gallery' })).toBe(true)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'all' })).toBe(true)

    expect(isUIFilterCommandEvent({ ...header, action: 'clear', targetView: 'library' })).toBe(true)
    expect(isUIFilterCommandEvent({ ...header, action: 'clear', targetView: 'gallery', resetKind: true })).toBe(true)
    expect(isUIFilterCommandEvent({ ...header, action: 'clear', targetView: 'all', resetKind: false })).toBe(true)

    for (const targetView of ['library', 'gallery', 'map', 'extensions'] as const) {
      expect(isUIFilterCommandEvent(UIFilterCommandDTO.createFrom({ ...header, action: 'navigate', targetView }))).toBe(
        true
      )
    }
    expect(
      isUIFilterCommandEvent(
        UIFilterCommandDTO.createFrom({
          ...header,
          action: 'navigate',
          targetView: 'settings',
          settingsTab: 'library',
          settingsSubPage: 'sync'
        })
      )
    ).toBe(true)
    expect(
      isUIFilterCommandEvent({
        ...header,
        action: 'navigate',
        targetView: 'settings',
        settingsTab: 'library',
        settingsSubPage: 'extension',
        extensionId: 'builtin.rss'
      })
    ).toBe(true)
    expect(
      isUIFilterCommandEvent({
        ...header,
        action: 'navigate',
        targetView: 'settings',
        settingsTab: '',
        settingsSubPage: ''
      })
    ).toBe(true)

    // Go 侧 OpenDrawer / CloseDrawer 未赋 TargetView，JSON 序列化与 createFrom 产物为 targetView: ''
    expect(
      isUIFilterCommandEvent(
        UIFilterCommandDTO.createFrom({
          ...header,
          action: 'open_drawer',
          drawerKind: 'preview',
          resourceId: 'res-1'
        })
      )
    ).toBe(true)
    expect(
      isUIFilterCommandEvent({
        ...header,
        action: 'open_drawer',
        drawerKind: 'detail',
        resourceId: 'res-2'
      })
    ).toBe(true)

    for (const drawerKind of ['preview', 'detail', 'settings', 'all', '', undefined] as const) {
      expect(
        isUIFilterCommandEvent(
          UIFilterCommandDTO.createFrom({
            ...header,
            action: 'close_drawer',
            ...(drawerKind !== undefined ? { drawerKind } : {})
          })
        )
      ).toBe(true)
    }
  })

  it('拒绝非对象、非法头部字段与未知 action', () => {
    expect(isUIFilterCommandEvent(null)).toBe(false)
    expect(isUIFilterCommandEvent(undefined)).toBe(false)
    expect(isUIFilterCommandEvent('navigate')).toBe(false)
    expect(isUIFilterCommandEvent([])).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, windowGeneration: -1, action: 'navigate', targetView: 'gallery' })).toBe(
      false
    )
    expect(
      isUIFilterCommandEvent({ ...header, windowGeneration: Number.NaN, action: 'navigate', targetView: 'gallery' })
    ).toBe(false)
    expect(
      isUIFilterCommandEvent({
        ...header,
        commandSeq: Number.POSITIVE_INFINITY,
        action: 'navigate',
        targetView: 'gallery'
      })
    ).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, commandSeq: -2, action: 'navigate', targetView: 'gallery' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, source: 123, action: 'navigate', targetView: 'gallery' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'unknown', targetView: 'gallery' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: '', targetView: 'gallery' })).toBe(false)
  })

  it('拒绝各 action 下不满足契约的字段取值', () => {
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'map' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'settings' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: '' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'library', criteria: [] })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'apply', targetView: 'library', criteria: 'bad' })).toBe(false)

    expect(isUIFilterCommandEvent({ ...header, action: 'clear', targetView: 'map' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'clear', targetView: 'all', resetKind: 'true' })).toBe(false)

    expect(isUIFilterCommandEvent({ ...header, action: 'navigate', targetView: 'all' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'navigate', targetView: '' })).toBe(false)
    expect(
      isUIFilterCommandEvent({ ...header, action: 'navigate', targetView: 'settings', settingsTab: 'invalid' })
    ).toBe(false)
    expect(
      isUIFilterCommandEvent({ ...header, action: 'navigate', targetView: 'settings', settingsSubPage: 'invalid' })
    ).toBe(false)
    expect(
      isUIFilterCommandEvent({
        ...header,
        action: 'navigate',
        targetView: 'settings',
        settingsSubPage: 'extension',
        extensionId: 123
      })
    ).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'navigate', targetView: 'settings', settingsTab: 1 })).toBe(
      false
    )

    expect(
      isUIFilterCommandEvent({ ...header, action: 'open_drawer', drawerKind: 'settings', resourceId: 'res-1' })
    ).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'open_drawer', drawerKind: 'preview', resourceId: '' })).toBe(
      false
    )
    expect(isUIFilterCommandEvent({ ...header, action: 'open_drawer', drawerKind: 'preview', resourceId: '   ' })).toBe(
      false
    )
    expect(isUIFilterCommandEvent({ ...header, action: 'open_drawer', drawerKind: 'detail' })).toBe(false)
    expect(
      isUIFilterCommandEvent({
        ...header,
        action: 'open_drawer',
        targetView: 42,
        drawerKind: 'detail',
        resourceId: 'res-1'
      })
    ).toBe(false)

    expect(isUIFilterCommandEvent({ ...header, action: 'close_drawer', drawerKind: 'invalid' })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'close_drawer', drawerKind: 1 })).toBe(false)
    expect(isUIFilterCommandEvent({ ...header, action: 'close_drawer', targetView: 42, drawerKind: 'all' })).toBe(false)
  })
})
