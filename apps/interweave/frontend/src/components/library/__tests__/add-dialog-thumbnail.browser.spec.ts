import '../../../assets/global.css'
// 图片 complete 语义与真实 load/error 事件只在真实浏览器成立，jsdom 无法覆盖。
import '@greypan/web-ui'

import type { WebUiButton } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { LibraryQueueItem, LibraryRuntime } from '../../../services/library'
import AddDialog from '../AddDialog.vue'
import EditTagsDialog from '../EditTagsDialog.vue'
import { createPreviewLease, type PreviewLeaseEntry } from '../previewLease'
import type { LibraryRestoreQueueItem } from '../restore'
import RestoreDialog from '../RestoreDialog.vue'

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function queueItem(overrides: Partial<LibraryQueueItem> = {}): LibraryQueueItem {
  return {
    id: 'queue-item',
    kind: 'file',
    resourceKind: ResourceKind.ResourceKindImage,
    title: '待添加图片',
    location: '/tmp/photo.png',
    tags: [],
    previewToken: 'opaque-token',
    mediaUrl: PIXEL,
    ...overrides
  }
}

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

/** 渲染读 lease.entries：浏览器用例按队列项的结算簿记构造等价条目。 */
function previewsFor(queue: LibraryQueueItem[]) {
  const previews: Record<string, PreviewLeaseEntry | undefined> = {}
  for (const item of queue) {
    if (item.previewToken && item.mediaUrl) {
      previews[item.id] = {
        kind: item.resourceKind,
        token: item.previewToken,
        mediaUrl: item.mediaUrl,
        path: item.location
      }
    }
  }
  return previews
}

function createLease(
  prepareFilePreview: LibraryRuntime['resources']['prepareFilePreview'],
  releaseFilePreview: LibraryRuntime['resources']['releaseFilePreview']
) {
  const runtime = {
    isAvailable: true,
    resources: { prepareFilePreview, releaseFilePreview },
    events: { onPreviewRevoked: () => () => {} }
  } as unknown as LibraryRuntime
  return createPreviewLease(runtime)
}

function mountDialog(queue: LibraryQueueItem[]) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)
  const app = createApp({
    render: () =>
      h(AddDialog, {
        open: true,
        queue,
        busy: false,
        mobile: false,
        tagColors: {},
        previews: previewsFor(queue),
        progress: { done: 0, total: 0 }
      })
  })
  apps.push(app)
  app.mount(host)
  return host
}

async function waitFor(condition: () => boolean, label: string, maxFrames = 300): Promise<void> {
  for (let i = 0; i < maxFrames; i++) {
    if (condition()) return
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  }
  throw new Error(`条件在 ${maxFrames} 帧内未成立：${label}`)
}

function expectFocusRingFits(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  const margins: number[] = []
  let ancestor: Element | null = element
  while (ancestor) {
    const root = ancestor.getRootNode()
    ancestor = ancestor.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    if (!(ancestor instanceof HTMLElement)) continue
    const style = getComputedStyle(ancestor)
    const bounds = ancestor.getBoundingClientRect()
    if (['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX)) {
      margins.push(rect.left - bounds.left, bounds.right - rect.right)
    }
    if (['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowY)) {
      margins.push(rect.top - bounds.top, bounds.bottom - rect.bottom)
    }
  }
  expect(margins.length).toBeGreaterThan(0)
  expect(Math.min(...margins)).toBeGreaterThanOrEqual(5)
}

describe('AddDialog 队列缩略图（真实浏览器）', () => {
  it('上传区、粘贴和队列操作的焦点环有完整显示空间', async () => {
    const original = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(1280, 800)
    try {
      const host = mountDialog([queueItem()])
      await nextTick()
      const drop = host.querySelector<HTMLButtonElement>('[data-file-drop-target="library-add-files"]')!
      const buttons = [...host.querySelectorAll<WebUiButton>('web-ui-button')].filter(button =>
        ['粘贴复制的文件', '重命名', '编辑标签', '移除待导入资源'].includes(button.getAttribute('aria-label') ?? '')
      )
      expect(buttons).toHaveLength(4)
      await waitFor(() => buttons.every(button => !!button.shadowRoot?.querySelector('button')), '按钮已渲染')
      expectFocusRingFits(drop)
      for (const button of buttons) expectFocusRingFits(button.shadowRoot!.querySelector('button')!)
    } finally {
      await page.viewport(original.width, original.height)
    }
  })

  it('找回资源的长标题和原链接截断，新链接输入框保留焦点环空间', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    const title = 'long-title-'.repeat(20)
    const location = `https://example.com/${'long-path-'.repeat(20)}`
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: true,
          queue: [
            {
              id: 'source',
              sourceId: 'source',
              resourceId: 'resource',
              resourceTitle: title,
              resourceKind: ResourceKind.ResourceKindWeb,
              kind: 'url',
              location,
              replacementLocation: location
            }
          ],
          busy: false,
          mobile: false,
          activeItemId: null,
          allUnavailableFiles: [],
          failedIds: [],
          chooseDirectory: async () => null,
          startScan: async () => 'scan',
          pollScan: async () => ({
            candidates: [],
            checked: 0,
            currentDirectory: '',
            skipped: 0,
            done: true,
            cancelled: false,
            error: ''
          }),
          cancelScan: async () => undefined,
          discardScan: async () => undefined,
          chooseFilePath: async () => null,
          lease: createLease(
            async () => ({ kind: ResourceKind.ResourceKindFile }),
            async () => undefined
          )
        })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()
    const name = host.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>('web-ui-middle-ellipsis')!
    await name.updateComplete
    const path = host.querySelector<HTMLElement>(`[title="${location}"]`)!
    expect(name.getAttribute('aria-label')).toBe(title)
    expect(name.shadowRoot?.textContent).toContain('…')
    expect(path.scrollWidth).toBeGreaterThan(path.clientWidth)
    host.querySelector<HTMLElement>('web-ui-button[aria-label^="手动选择"]')!.click()
    await nextTick()
    const input = host.querySelector<HTMLElement>('web-ui-textarea')!
    await waitFor(() => input.getBoundingClientRect().height > 0, '找回输入框已渲染')
    expect(input.querySelector('[slot="suffix"] web-ui-button[aria-label="粘贴链接"]')).not.toBeNull()
    input.shadowRoot!.querySelector('textarea')!.focus()
    expectFocusRingFits(input)
  })

  it('找回弹窗空态在内容区居中，连接箭头随布局转向', async () => {
    const original = { width: window.innerWidth, height: window.innerHeight }
    const mobile = ref(false)
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: true,
          queue: [
            {
              id: 's',
              sourceId: 's',
              resourceId: 'r',
              resourceTitle: '文件',
              resourceKind: ResourceKind.ResourceKindImage,
              kind: 'file',
              location: '/old.png',
              replacementLocation: ''
            }
          ],
          busy: false,
          error: '',
          mobile: mobile.value,
          activeItemId: null,
          allUnavailableFiles: [],
          failedIds: [],
          chooseDirectory: async () => null,
          startScan: async () => 'scan',
          pollScan: async () => ({
            candidates: [],
            checked: 0,
            currentDirectory: '',
            skipped: 0,
            done: true,
            cancelled: false,
            error: ''
          }),
          cancelScan: async () => undefined,
          discardScan: async () => undefined,
          chooseFilePath: async () => null,
          lease: createLease(
            async () => ({ kind: ResourceKind.ResourceKindFile }),
            async () => undefined
          )
        })
    })
    apps.push(app)
    app.mount(host)
    try {
      for (const width of [1280, 700, 600]) {
        await page.viewport(width, 800)
        mobile.value = width <= 640
        await nextTick()
        await waitFor(
          () =>
            !!host.querySelector<HTMLElement>('section[aria-label="已找到"] web-ui-empty')?.getBoundingClientRect()
              .height,
          '空态已显示'
        )
        const sections = [...host.querySelectorAll<HTMLElement>('section[aria-label]')]
        const surface = sections[1].querySelector<HTMLElement>('web-ui-empty')!.parentElement!
        const empty = surface.querySelector<HTMLElement>('web-ui-empty')!
        const a = surface.getBoundingClientRect()
        const b = empty.getBoundingClientRect()
        expect(Math.abs((a.left + a.right - b.left - b.right) / 2)).toBeLessThan(2)
        expect(Math.abs((a.top + a.bottom - b.top - b.bottom) / 2)).toBeLessThan(2)
        expect(empty.getAttribute('description')).toContain('手动找回')
        const first = sections[0].getBoundingClientRect()
        const second = sections[1].getBoundingClientRect()
        expect(width > 640 ? second.left > first.right : second.top > first.bottom).toBe(true)
        const arrow = host.querySelector<HTMLElement>('section + div web-ui-icon')!
        expect(getComputedStyle(arrow).rotate === '90deg' || getComputedStyle(arrow).transform !== 'none').toBe(
          width <= 640
        )
      }
    } finally {
      await page.viewport(original.width, original.height)
    }
  })

  it('Tab 可依次到达待导入资源的操作按钮', async () => {
    const host = mountDialog([queueItem()])
    await nextTick()
    const edit = host.querySelector<WebUiButton>('web-ui-button[aria-label="重命名"]')!
    const tags = host.querySelector<WebUiButton>('web-ui-button[aria-label="编辑标签"]')!
    const remove = host.querySelector<WebUiButton>('web-ui-button[aria-label="移除待导入资源"]')!
    await waitFor(() => !!edit.shadowRoot?.querySelector('button'), '操作按钮已渲染')
    edit.shadowRoot!.querySelector('button')!.focus()
    await userEvent.tab()
    expect(tags.shadowRoot?.activeElement?.tagName).toBe('BUTTON')
    await userEvent.tab()
    expect(remove.shadowRoot?.activeElement?.tagName).toBe('BUTTON')
  })

  it('标签输入后 Tab 能到达添加和底部按钮', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    const app = createApp({
      render: () => h(EditTagsDialog, { open: true, target: queueItem(), allTagNames: [], tagColors: {}, busy: false })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()
    const input = host.querySelector('web-ui-input')!
    await waitFor(() => !!input.shadowRoot?.querySelector('input'), '标签输入框已渲染')
    input.shadowRoot!.querySelector('input')!.focus()
    await userEvent.keyboard('tag')
    await nextTick()
    const add = host.querySelector<WebUiButton>('web-ui-button[aria-label="确认添加标签"]')!
    await userEvent.tab()
    expect(add.shadowRoot?.activeElement?.tagName).toBe('BUTTON')
    await userEvent.tab()
    const save = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
      button => button.textContent?.trim() === '更新标签'
    )!
    expect(save.shadowRoot?.activeElement?.tagName).toBe('BUTTON')
  })

  it('长名称和路径完整换行，编辑名称仍可操作', async () => {
    const original = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(1280, 800)
    await waitFor(() => window.innerWidth === 1280, '桌面视口生效')
    try {
      const title = 'long-name-'.repeat(16)
      const location = `/tmp/${'long-path-'.repeat(20)}file.png`
      const host = mountDialog([queueItem({ title, location })])
      await nextTick()
      // 字体换装会改变长文本的换行行数：先等字体就绪，before/after 才是同一套度量。
      await document.fonts.ready
      const name = [...host.querySelectorAll('span')].find(element => element.textContent?.trim() === title)!
      const path = host.querySelector<HTMLElement>(`[title="${location}"]`)!
      await waitFor(() => name.getBoundingClientRect().height > 0, '名称可见')
      const before = name.getBoundingClientRect()
      const beforeRow = name.closest('li')!.getBoundingClientRect()
      expect(name.getBoundingClientRect().height).toBeGreaterThan(25)
      expect(path.getBoundingClientRect().height).toBeGreaterThan(20)
      expect(path.scrollWidth).toBeLessThanOrEqual(path.clientWidth + 1)
      const edit = host.querySelector<WebUiButton>('web-ui-button[aria-label="重命名"]')!
      edit.click()
      await waitFor(() => !!host.querySelector('web-ui-editable-text'), '进入名称编辑')
      const editor = host.querySelector('web-ui-editable-text')!
      await waitFor(() => editor.hasAttribute('editing'), '名称编辑器获得焦点')
      // 编辑器进入 editing 与 textarea 完成换行布局不在同一帧：连续两帧尺寸一致再量。
      let previous = editor.getBoundingClientRect()
      await waitFor(() => {
        const current = editor.getBoundingClientRect()
        const stable = current.height === previous.height && current.top === previous.top
        previous = current
        return stable
      }, '编辑器布局稳定')
      const after = editor.getBoundingClientRect()
      expect(after.height).toBeCloseTo(before.height, 0)
      const afterRow = editor.closest('li')!.getBoundingClientRect()
      expect(after.top - afterRow.top).toBeCloseTo(before.top - beforeRow.top, 0)
      expect(after.left).toBeCloseTo(before.left, 0)
    } finally {
      await page.viewport(original.width, original.height)
    }
  })

  it('短标题右侧依次显示编辑名称、标签和删除操作', async () => {
    const host = mountDialog([queueItem({ title: '短名称' })])
    await nextTick()
    const actions = ['重命名', '编辑标签', '移除待导入资源'].map(label =>
      host.querySelector<HTMLElement>(`web-ui-button[aria-label="${label}"]`)!
    )
    expect(actions.every(Boolean)).toBe(true)
    expect(actions[0]!.getBoundingClientRect().right).toBeLessThanOrEqual(actions[1]!.getBoundingClientRect().left)
    expect(actions[1]!.getBoundingClientRect().right).toBeLessThanOrEqual(actions[2]!.getBoundingClientRect().left)
    const name = [...host.querySelectorAll('span')].find(element => element.textContent?.trim() === '短名称')!
    const rect = name.getBoundingClientRect()
    const action = actions[0]!.getBoundingClientRect()
    expect(Math.abs((rect.top + rect.bottom) / 2 - (action.top + action.bottom) / 2)).toBeLessThan(2)
  })

  it('空队列的左右标题在同一水平线上', async () => {
    const original = { width: window.innerWidth, height: window.innerHeight }
    try {
      await page.viewport(1280, 800)
      await waitFor(() => window.innerWidth === 1280, '桌面视口生效')
      const host = mountDialog([])
      await nextTick()
      const empties = [...host.querySelectorAll<HTMLElement>('web-ui-empty')]
      expect(empties).toHaveLength(2)
      await waitFor(() => empties.every(empty => !!empty.shadowRoot?.querySelector('.empty-title')), '空状态已渲染')
      const titles = empties.map(empty => empty.shadowRoot!.querySelector('.empty-title')!.getBoundingClientRect())
      expect(Math.abs(titles[0]!.top - titles[1]!.top)).toBeLessThan(2)
    } finally {
      await page.viewport(original.width, original.height)
    }
  })

  it('图片加载完成后点「编辑名称」，各队列项缩略图不消失、fallback 不叠加', async () => {
    const queue = ref([
      queueItem(),
      queueItem({
        id: 'queue-item-2',
        title: '第二张',
        location: '/tmp/photo-2.png',
        previewToken: 'token-2',
        mediaUrl: PIXEL
      })
    ])
    const host = mountDialog(queue.value)
    await nextTick()

    const thumbnails = [...host.querySelectorAll<HTMLElement>('[data-queue-thumbnail]')]
    expect(thumbnails, '两个图片项都渲染在 button 里').toHaveLength(2)
    const images = thumbnails.map(thumbnail => thumbnail.querySelector('img')!)
    expect(images.every(image => !!image)).toBe(true)

    for (const image of images) {
      await waitFor(() => image.complete && image.naturalWidth > 0, '图片加载完成')
    }
    await waitFor(() => thumbnails.every(thumbnail => !thumbnail.querySelector('web-ui-icon')), '加载后 fallback 退场')

    const editButton = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
      candidate => candidate.getAttribute('aria-label') === '重命名'
    )!
    editButton.click()
    await nextTick()
    await nextTick()
    // 渲染与 pre-watch 都跑完后，再等几帧观察后续事件（error / 重载）。
    await waitFor(() => host.querySelector('web-ui-editable-text') !== null, '进入编辑态')

    expect(host.querySelector('web-ui-editable-text')).not.toBeNull()
    const thumbnailsAfter = [...host.querySelectorAll<HTMLElement>('[data-queue-thumbnail]')]
    expect(thumbnailsAfter, '编辑态下缩略图容器不重建').toEqual(thumbnails)
    for (let index = 0; index < images.length; index++) {
      expect(thumbnailsAfter[index]?.querySelector('img'), `第 ${index + 1} 项的 img 仍在`).toBe(images[index])
      expect(thumbnailsAfter[index]?.querySelector('web-ui-icon'), `第 ${index + 1} 项 fallback 不叠加`).toBeNull()
    }
  })

  it('扫描范围弹窗为底部开关保留足够按压阴影空间，不被内容区裁切', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: true,
          queue: [
            {
              id: 's1',
              sourceId: 's1',
              resourceId: 'r1',
              resourceTitle: '缺失文件',
              resourceKind: ResourceKind.ResourceKindImage,
              kind: 'file',
              location: '/missing/a.png',
              replacementLocation: ''
            }
          ],
          allUnavailableFiles: [
            {
              id: 's2',
              sourceId: 's2',
              resourceId: 'r2',
              resourceTitle: '其他缺失文件',
              resourceKind: ResourceKind.ResourceKindImage,
              kind: 'file',
              location: '/missing/b.png',
              replacementLocation: ''
            }
          ],
          busy: false,
          mobile: false,
          activeItemId: null,
          failedIds: [],
          chooseDirectory: async () => null,
          startScan: async () => 'scan',
          pollScan: async () => ({
            candidates: [],
            checked: 0,
            currentDirectory: '',
            skipped: 0,
            done: true,
            cancelled: false,
            error: ''
          }),
          cancelScan: async () => undefined,
          discardScan: async () => undefined,
          chooseFilePath: async () => null,
          lease: createLease(
            async () => ({ kind: ResourceKind.ResourceKindFile }),
            async () => undefined
          )
        })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()
    const scanButton = [...host.querySelectorAll<HTMLElement>('web-ui-button')].find(btn =>
      btn.textContent?.includes('一键扫描')
    )!
    scanButton.click()
    await nextTick()
    const scanDialog = host.querySelectorAll<HTMLElement>('web-ui-dialog')[1]!
    const switchEl = scanDialog.querySelector<HTMLElement>('web-ui-switch')!
    await waitFor(() => switchEl.getBoundingClientRect().height > 0, '扫描范围开关已渲染')
    const desc = scanDialog.shadowRoot!.querySelector<HTMLElement>('.desc')!
    const descRect = desc.getBoundingClientRect()
    const switchRect = switchEl.getBoundingClientRect()
    expect(descRect.bottom - switchRect.bottom).toBeGreaterThanOrEqual(18)
  })

  it('导入资源列表进入「导入中」状态时列表项高度不发生变化（无抖动）', async () => {
    const original = { width: window.innerWidth, height: window.innerHeight }
    try {
      await page.viewport(1280, 800)
      await waitFor(() => window.innerWidth === 1280, '桌面视口生效')
      const queue = ref<LibraryQueueItem[]>([
        queueItem({
          id: 'import-row-1',
          title: '一段较长的待导入文件名称用于验证多行折行时不会因为状态切换而跳动.png',
          location: '/Users/demo/Pictures/long-folder-name/photo-1.png'
        }),
        queueItem({
          id: 'import-row-2',
          title: '第二张',
          location: '/tmp/photo-2.png',
          previewToken: 'token-2',
          mediaUrl: PIXEL
        })
      ])
      const host = document.createElement('div')
      document.body.append(host)
      hosts.push(host)
      const app = createApp({
        render: () =>
          h(AddDialog, {
            open: true,
            queue: queue.value,
            busy: queue.value.some(item => item.status === 'importing'),
            mobile: false,
            tagColors: {},
            previews: previewsFor(queue.value),
            progress: { done: 0, total: queue.value.length }
          })
      })
      apps.push(app)
      app.mount(host)

      await waitFor(
        () =>
          Boolean(host.querySelector('[data-overlayscrollbars-viewport]')) &&
          host.querySelectorAll('[data-dialog-row]').length === 2,
        '待导入行已渲染'
      )
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))))
      const beforeHeights = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')].map(
        row => row.getBoundingClientRect().height
      )

      queue.value = [{ ...queue.value[0]!, status: 'importing' }, queue.value[1]!]
      await nextTick()
      await waitFor(
        () => host.querySelector('[data-dialog-row][data-importing="true"] [role="status"]') !== null,
        '导入中提示已显示'
      )

      const afterHeights = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')].map(
        row => row.getBoundingClientRect().height
      )
      expect(Math.abs(afterHeights[0]! - beforeHeights[0]!)).toBeLessThan(0.5)
      expect(Math.abs(afterHeights[1]! - beforeHeights[1]!)).toBeLessThan(0.5)
    } finally {
      await page.viewport(original.width, original.height)
    }
  })

  it('找回资源列表进入「找回中」状态时列表项高度不发生变化（无抖动）', async () => {
    const activeItemId = ref<string | null>(null)
    const busy = ref(false)
    const restoreItems: LibraryRestoreQueueItem[] = [
      {
        id: 'restore-1',
        sourceId: 'restore-1',
        resourceId: 'res-1',
        resourceTitle: '损坏的视频资源',
        resourceKind: ResourceKind.ResourceKindVideo,
        kind: 'file',
        location: '/Users/demo/Videos/clip.mp4',
        replacementLocation: ''
      },
      {
        id: 'restore-2',
        sourceId: 'restore-2',
        resourceId: 'res-2',
        resourceTitle: '另一条资源',
        resourceKind: ResourceKind.ResourceKindDocument,
        kind: 'file',
        location: '/Users/demo/Docs/readme.md',
        replacementLocation: ''
      }
    ]
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: true,
          queue: restoreItems,
          busy: busy.value,
          mobile: false,
          activeItemId: activeItemId.value,
          allUnavailableFiles: [],
          failedIds: [],
          chooseFilePath: async () => null,
          chooseDirectory: async () => null,
          startScan: async () => 'scan',
          pollScan: async () => ({
            candidates: [],
            checked: 0,
            currentDirectory: '',
            skipped: 0,
            done: true,
            cancelled: false,
            error: ''
          }),
          cancelScan: async () => undefined,
          discardScan: async () => undefined,
          lease: createPreviewLease({
            isAvailable: true,
            resources: {
              prepareFilePreview: async () => ({ kind: ResourceKind.ResourceKindVideo }),
              releaseFilePreview: async () => undefined
            },
            events: { onPreviewRevoked: () => () => {} }
          } as unknown as LibraryRuntime)
        })
    })
    apps.push(app)
    app.mount(host)

    await waitFor(() => host.querySelectorAll('[data-dialog-row]').length === 2, '找回列表行已渲染')
    const beforeHeights = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')].map(
      row => row.getBoundingClientRect().height
    )

    busy.value = true
    activeItemId.value = 'restore-1'
    await nextTick()
    await waitFor(
      () => host.querySelector('[data-dialog-row][data-restoring="true"] [role="status"]') !== null,
      '找回中提示已显示'
    )

    const afterHeights = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')].map(
      row => row.getBoundingClientRect().height
    )
    expect(Math.abs(afterHeights[0]! - beforeHeights[0]!)).toBeLessThan(0.5)
    expect(Math.abs(afterHeights[1]! - beforeHeights[1]!)).toBeLessThan(0.5)
  })
})
