// @vitest-environment jsdom

import { toast } from '@greypan/web-ui/components/toast'
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, type App as VueApp } from 'vue'

import { MONO_DIGITS_CLASS, MonoDigits, splitNumericSegments } from '@/components/mono-digits'
import type { LibraryQueueItem, LibraryRuntime } from '@/services/library'
import type { ResourceView } from '@/stores/library'

import {
  ResourceKind,
  TagColor
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ConfirmDialog from '../components/confirm-dialog/index.vue'
import DetailDrawer from '../components/detail-drawer/index.vue'
import ResourceLinkDialog from '../components/resource-link-dialog/index.vue'
import ResourceRow from '../components/resource-row/index.vue'
import RestoreRow from '../components/restore-dialog/components/restore-row/index.vue'
import RestoreDialog from '../components/restore-dialog/index.vue'
import TagPill from '../components/tag-pill/index.vue'
import AddDialog from '../pages/library/-components/add-dialog/index.vue'
import MapHeader from '../pages/map/-components/map-header/index.vue'
import { createPreviewLease } from '../utils/library/preview-lease'
import type { LibraryRestoreQueueItem } from '../utils/library/restore'

import { createTestRestoreSession } from './fixtures/test-restore-session'
import { stubLayout } from './fixtures/virtual-layout'

const mounted: Array<{ app: VueApp; host: HTMLElement }> = []
let restoreLayout: (() => void) | null = null

beforeEach(() => {
  restoreLayout = stubLayout()
})

afterEach(() => {
  vi.useRealTimers()
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  restoreLayout?.()
  restoreLayout = null
})

function mountComponent(render: () => ReturnType<typeof h>): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render })
  mounted.push({ app, host })
  app.mount(host)
  return host
}

function monoDigitTexts(host: HTMLElement): string[] {
  return [...host.querySelectorAll('.font-mono.tabular-nums')].map(node => node.textContent?.trim() ?? '')
}

function makeResource(overrides: Partial<ResourceView> = {}): ResourceView {
  return {
    id: 'r1',
    title: '示例资源',
    note: '',
    createdAt: new Date(2026, 0, 15, 12, 0).getTime(),
    updatedAt: new Date(2026, 1, 20, 12, 0).getTime(),
    sources: [
      {
        id: 's1',
        type: 'file',
        location: '/tmp/a.png',
        available: true,
        isPreferred: true,
        orderIndex: 0,
        mediaUrl: null,
        thumbnailUrl: null,
        metadata: null
      },
      {
        id: 's2',
        type: 'url',
        location: 'https://example.com',
        available: true,
        isPreferred: false,
        orderIndex: 1,
        mediaUrl: null,
        thumbnailUrl: null,
        metadata: null
      }
    ],
    preferred: null,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 2 * 1024 * 1024,
    ...overrides
  }
}

describe('全局等宽数字字体（mono-digits）', () => {
  it('splitNumericSegments 正确切分纯文本、独立比值、千分位小数及混合文案', () => {
    expect(MONO_DIGITS_CLASS).toBe('font-mono tabular-nums')
    expect(splitNumericSegments('')).toEqual([])
    expect(splitNumericSegments('确认导入')).toEqual([{ text: '确认导入', numeric: false }])
    expect(splitNumericSegments('3 / 20')).toEqual([{ text: '3 / 20', numeric: true }])
    expect(splitNumericSegments('今天下午 3:31')).toEqual([
      { text: '今天下午 ', numeric: false },
      { text: '3:31', numeric: true }
    ])
    expect(splitNumericSegments('Today at 3:31 PM')).toEqual([
      { text: 'Today at ', numeric: false },
      { text: '3:31', numeric: true },
      { text: ' PM', numeric: false }
    ])
    expect(splitNumericSegments('2026-01-15')).toEqual([{ text: '2026-01-15', numeric: true }])
    expect(splitNumericSegments('已检查 1,234.5 项')).toEqual([
      { text: '已检查 ', numeric: false },
      { text: '1,234.5', numeric: true },
      { text: ' 项', numeric: false }
    ])
    expect(splitNumericSegments('共 1,234 项（已完成 3 / 12，占比 25.5%）')).toEqual([
      { text: '共 ', numeric: false },
      { text: '1,234', numeric: true },
      { text: ' 项（已完成 ', numeric: false },
      { text: '3 / 12', numeric: true },
      { text: '，占比 ', numeric: false },
      { text: '25.5', numeric: true },
      { text: '%）', numeric: false }
    ])
  })

  it('ResourceRow：文件大小、时间数字片段与来源计数使用等宽数字，非数字文本保持系统字体', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 15, 16, 0))
    const host = mountComponent(() =>
      h(ResourceRow, {
        resource: makeResource({ createdAt: new Date(2026, 0, 15, 15, 31).getTime() }),
        index: 0,
        total: 1,
        mediaUrl: null,
        active: false,
        checked: false,
        checkedAbove: false,
        checkedBelow: false,
        selectionMode: false,
        editingNameKey: null,
        editorRef: () => () => {},
        tabbable: true
      })
    )
    await nextTick()
    const timeEl = host.querySelector('time')
    expect(timeEl?.textContent).toBe('今天下午 3:31')
    expect(timeEl?.classList.contains('font-mono')).toBe(false)
    expect(monoDigitTexts(host)).toEqual(expect.arrayContaining(['2 MB', '3:31', '2']))
  })

  it('DetailDrawer：按行校验大小、创建于与最后修改于使用等宽数字，非数值字段不带等宽类', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0))
    const resource = makeResource()
    const host = mountComponent(() =>
      h(DetailDrawer, {
        open: true,
        resource,
        mobile: false,
        editingNameKey: null,
        editorRef: () => () => {},
        replacingSourceIds: [],
        resolveDefaultOpenWith: () => Promise.resolve(''),
        resolveDefaultOpenWithIcon: () => Promise.resolve(null),
        fileManagerIconUrl: null
      })
    )
    await nextTick()

    const rows = [...host.querySelectorAll('[data-detail-row]')]
    const valueOf = (label: string) =>
      rows.find(row => row.querySelector('span')?.textContent?.trim() === label)?.querySelector('small') ?? null

    const sizeValue = valueOf('大小')
    expect(sizeValue?.classList.contains('font-mono')).toBe(true)
    expect(sizeValue?.classList.contains('tabular-nums')).toBe(true)
    expect(sizeValue?.textContent?.trim()).toBe('2 MB')

    for (const [label, expectedText] of [
      ['创建于', '2026-01-15'],
      ['最后修改于', '2026-02-20']
    ] as const) {
      const value = valueOf(label)
      expect(value, `${label} 应渲染数值节点`).not.toBeNull()
      expect(value!.classList.contains('font-mono'), `${label} 外层容器不带 font-mono`).toBe(false)
      expect(value!.textContent?.trim()).toBe(expectedText)
      expect(monoDigitTexts(value!)).toEqual([expectedText])
    }
    expect(valueOf('类型')?.classList.contains('font-mono')).toBe(false)
  })

  it('AddDialog：队列数量与导入进度比值使用等宽数字', async () => {
    const queue: LibraryQueueItem[] = [
      {
        id: 'q1',
        kind: 'file',
        title: '测试文件',
        location: '/tmp/test.png',
        tags: [],
        resourceKind: ResourceKind.ResourceKindImage,
        previewToken: null,
        mediaUrl: null
      }
    ]
    const host = mountComponent(() =>
      h(AddDialog, {
        open: true,
        queue,
        busy: true,
        mobile: false,
        tagColors: {},
        previews: {},
        progress: { done: 1, total: 3 }
      })
    )
    await nextTick()
    expect(monoDigitTexts(host)).toEqual(expect.arrayContaining(['1', '1 / 3']))
  })

  it('RestoreDialog 与 RestoreRow：队列计数、扫描统计、候选触发与候选列表使用等宽数字', async () => {
    const runtime = fromPartial<LibraryRuntime>({
      isAvailable: true,
      resources: {
        prepareFilePreview: vi.fn<() => Promise<{ kind: ResourceKind }>>(async () => ({
          kind: ResourceKind.ResourceKindImage
        })),
        releaseFilePreview: vi.fn<() => Promise<void>>(async () => undefined)
      },
      events: { onPreviewRevoked: () => () => {} }
    })
    const item: LibraryRestoreQueueItem = {
      id: 'src-1',
      sourceId: 'src-1',
      resourceId: 'res-1',
      resourceTitle: '失效文件',
      resourceKind: ResourceKind.ResourceKindImage,
      kind: 'file',
      location: '/old/a.png',
      replacementLocation: ''
    }
    const candidateModifiedAt = new Date(2026, 0, 15, 9, 30).getTime()
    const makeCandidate = (path: string) => ({
      sourceID: item.sourceId,
      path,
      size: 1024 * 1024,
      modifiedAt: candidateModifiedAt,
      matchReasons: ['name'],
      snapshot: path
    })
    const notification = vi.spyOn(toast, 'info').mockReturnValue('scan-toast')

    const { session, dispose } = createTestRestoreSession({
      queue: [item],
      allUnavailableFiles: [item],
      ports: {
        startScan: async () => 'scan-1',
        pollScan: async () => ({
          candidates: [makeCandidate('/new/a-1.png'), makeCandidate('/new/a-2.png')],
          checked: 12,
          currentDirectory: '/',
          skipped: 3,
          done: true,
          cancelled: false,
          error: ''
        }),
        lease: createPreviewLease(runtime)
      }
    })

    try {
      const dialogHost = mountComponent(() =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session
        })
      )
      const rowHost = mountComponent(() =>
        h(RestoreRow, {
          item,
          pending: false,
          location: '/new/a-1.png',
          source: null,
          locked: false,
          active: false,
          candidateCount: 4,
          matchReasons: []
        })
      )
      await nextTick()
      expect(monoDigitTexts(dialogHost)).toEqual(expect.arrayContaining(['1', '0']))
      expect(monoDigitTexts(rowHost)).toEqual(expect.arrayContaining(['4']))

      const button = (text: string) =>
        [...dialogHost.querySelectorAll<HTMLElement>('button, web-ui-button')].find(
          el => el.textContent?.trim() === text
        )!
      button('一键扫描').click()
      await nextTick()
      button('扫描全盘').click()

      await vi.waitFor(() => expect(dialogHost.textContent).toContain('共 2 个候选'))
      const statNumbers = [...dialogHost.querySelectorAll<HTMLElement>('.scan-stats strong')]
      expect(statNumbers).toHaveLength(3)
      for (const stat of statNumbers) {
        expect(stat.classList.contains('font-mono')).toBe(true)
        expect(stat.classList.contains('tabular-nums')).toBe(true)
      }
      expect(statNumbers.map(node => node.textContent?.trim())).toEqual(['12', '3', '1'])

      const candidateTrigger = button('共 2 个候选，切换文件')
      expect(candidateTrigger.querySelector('.font-mono.tabular-nums')?.textContent?.trim()).toBe('2')
      candidateTrigger.click()
      await nextTick()

      const choice = [...dialogHost.querySelectorAll<HTMLButtonElement>('.candidate-option')].find(el =>
        el.textContent?.includes('/new/a-2.png')
      )!
      expect(choice).toBeTruthy()
      const candidateMono = [...choice.querySelectorAll<HTMLElement>('.font-mono.tabular-nums')]
      expect(candidateMono.length).toBeGreaterThanOrEqual(2)
      expect(candidateMono[0]?.textContent?.trim()).toBe('1 MB')
      expect(candidateMono[1]?.textContent?.trim()).toBe('2026-01-15')
    } finally {
      dispose()
      notification.mockRestore()
    }
  })

  it('MonoDigits：默认仅包数字片段，whole 模式整段包单个等宽节点，空值不渲染节点', async () => {
    const mixedHost = mountComponent(() => h(MonoDigits, { text: '今天下午 3:31（共 12 项）' }))
    const wholeHost = mountComponent(() => h(MonoDigits, { text: '2 MB', whole: true }))
    const emptyHost = mountComponent(() => h(MonoDigits, { text: null }))
    await nextTick()

    expect(mixedHost.textContent).toBe('今天下午 3:31（共 12 项）')
    expect(monoDigitTexts(mixedHost)).toEqual(['3:31', '12'])
    expect(wholeHost.children).toHaveLength(1)
    expect(monoDigitTexts(wholeHost)).toEqual(['2 MB'])
    expect(emptyHost.textContent).toBe('')
    expect(emptyHost.querySelectorAll('.font-mono.tabular-nums')).toHaveLength(0)
  })

  it('TagPill：计数使用等宽数字', async () => {
    const host = mountComponent(() => h(TagPill, { label: '设计', count: 5 }))
    await nextTick()
    const countNode = [...host.querySelectorAll<HTMLElement>('.font-mono.tabular-nums')].find(
      node => node.textContent?.trim() === '5'
    )
    expect(countNode).toBeTruthy()
    expect(countNode?.classList.contains('font-mono')).toBe(true)
    expect(countNode?.classList.contains('tabular-nums')).toBe(true)
  })

  it('MapHeader：搜索候选标签的资源数使用等宽数字', async () => {
    const host = mountComponent(() =>
      h(MapHeader, {
        candidates: [{ kind: 'star', id: 'tag-a', name: '设计', color: TagColor.TagColorBlue, resourceCount: 5 }],
        canGoBack: false,
        canGoForward: false,
        motionEnabled: false,
        mobile: false
      })
    )
    await nextTick()
    host.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')!.click()
    await nextTick()
    const option = host.querySelector<HTMLElement>('[data-testid="map-search-option-tag-a"]')
    expect(option).not.toBeNull()
    expect(option?.textContent).toContain('设计')
    const countNode = option?.querySelector<HTMLElement>('.font-mono.tabular-nums')
    expect(countNode?.textContent?.trim()).toBe('5')
  })

  it('ResourceLinkDialog：识别、去重、无效链接与提交按钮计数使用等宽数字', async () => {
    const host = mountComponent(() =>
      h(ResourceLinkDialog, {
        open: true,
        initialValue: 'https://a.example.com\nhttps://A.example.com:443/\nhttps://b.example.com\nhttps://[bad',
        mode: 'add'
      })
    )
    await nextTick()
    const summary = [...host.querySelectorAll<HTMLElement>('p')].find(node => node.textContent?.includes('识别到'))
    expect(summary).toBeTruthy()
    expect(monoDigitTexts(summary!)).toEqual(['2', '1', '1'])
    const submitButton = [...host.querySelectorAll<HTMLElement>('web-ui-button')].find(node =>
      node.textContent?.includes('添加 2 条链接')
    )
    expect(submitButton).toBeTruthy()
    expect(submitButton?.textContent?.replace(/\s+/g, ' ').trim()).toBe('添加 2 条链接')
    expect(monoDigitTexts(submitButton!)).toEqual(['2'])
  })

  it('ConfirmDialog：动态文案中的数字片段使用等宽数字', async () => {
    const confirmHost = mountComponent(() =>
      h(ConfirmDialog, {
        open: true,
        title: '批量删除',
        message: '确认删除选中的 12 项资源吗？',
        confirmLabel: '删除 12 项',
        busy: false,
        danger: true,
        compact: false
      })
    )
    await nextTick()
    expect(monoDigitTexts(confirmHost)).toEqual(expect.arrayContaining(['12']))
  })
})
