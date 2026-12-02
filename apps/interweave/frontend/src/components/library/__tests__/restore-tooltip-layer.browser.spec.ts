import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiTooltip } from '@greypan/web-ui'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { LibraryRestoreQueueItem } from '../restore'
import RestoreDialog from '../RestoreDialog.vue'

import { createTestRestoreSession } from './testRestoreSession'

const items: LibraryRestoreQueueItem[] = [
  {
    id: 'row-1',
    sourceId: 'row-1',
    resourceId: 'res-1',
    resourceTitle: '25.png',
    resourceKind: ResourceKind.ResourceKindImage,
    kind: 'file',
    location: '/old/25.png',
    replacementLocation: ''
  },
  {
    id: 'row-2',
    sourceId: 'row-2',
    resourceId: 'res-2',
    resourceTitle: '24.png',
    resourceKind: ResourceKind.ResourceKindImage,
    kind: 'file',
    location: '/old/24.png',
    replacementLocation: ''
  }
]

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []
const cleanups: (() => void)[] = []

beforeEach(async () => {
  await document.fonts.ready
})

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const cleanup of cleanups.splice(0)) cleanup()
  for (const host of hosts.splice(0)) host.remove()
})

describe('RestoreDialog tooltip 层级', () => {
  it('开启 portal 后首行手动选取 tooltip 渲染在 dialog top layer 且不被第二行按钮遮挡', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const { session, dispose } = createTestRestoreSession({ queue: items })
    cleanups.push(dispose)
    const app = createApp({
      render: () =>
        h('web-ui-theme', { appearance: 'light', motion: 'reduced' }, [
          h(RestoreDialog, {
            open: session.open.value,
            mobile: false,
            session
          })
        ])
    })
    apps.push(app)
    app.mount(host)

    await nextTick()
    const dialogHost = host.querySelector<HTMLElement & { updateComplete?: Promise<boolean> }>('web-ui-dialog')!
    await dialogHost.updateComplete
    const nativeDialog = query(dialogHost.shadowRoot, 'dialog')
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    const rows = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')]
    expect(rows).toHaveLength(2)

    const firstTooltip = rows[0]!.querySelector<WebUiTooltip>('web-ui-tooltip')!
    expect(firstTooltip.hasAttribute('portal')).toBe(true)

    firstTooltip.show({ instant: true })
    await firstTooltip.updateComplete
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    // portal 挂进原生 <dialog> 的 top layer，且位于对话主体之后，不被虚拟列表行 stacking context 锁住
    const portalHosts = [...nativeDialog.children].filter(el => el.shadowRoot?.querySelector('.tooltip-panel.portal'))
    expect(portalHosts).toHaveLength(1)
    const portalHost = portalHosts[0]!
    const dialogBody = nativeDialog.querySelector('.wui-dialog-body')!
    const children = [...nativeDialog.children]
    expect(children.indexOf(portalHost)).toBeGreaterThan(children.indexOf(dialogBody))

    const panel = query<HTMLElement>(portalHost.shadowRoot, '.tooltip-panel.portal')
    expect(panel.textContent?.trim()).toBe('手动选取')
    const panelStyle = getComputedStyle(panel)
    expect(panelStyle.position).toBe('fixed')
    expect(Number(panelStyle.zIndex)).toBeGreaterThanOrEqual(1000)

    const panelRect = panel.getBoundingClientRect()
    expect(panelRect.width).toBeGreaterThan(0)
    expect(panelRect.height).toBeGreaterThan(0)

    // 原宿主 shadow 内的本地面板处于隐藏态，不会在行内渲染
    const localPanel = query<HTMLElement>(firstTooltip.shadowRoot, '.tooltip-panel:not(.portal)')
    expect(getComputedStyle(localPanel).display).toBe('none')
  })
})
