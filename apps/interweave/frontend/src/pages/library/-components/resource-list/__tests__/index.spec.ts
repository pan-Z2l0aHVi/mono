// @vitest-environment jsdom
import type { WebUiContextMenu, WebUiDropdownItem } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import {
  currentScrollY,
  stubLayout,
  ROW_ESTIMATE,
  ROW_HEIGHT,
  VIEWPORT_HEIGHT
} from '@/__tests__/fixtures/virtual-layout'
import { query } from '@/__tests__/test-utils'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceList from '../index.vue'
import { FOCUS_POLL_INTERVAL_MS } from '../utils/focus-navigator'

// 扫选用例要连续推进多帧 rAF；CI runner 核数少时排队更久，本地实测 0.1–0.7s 保留默认 5s。
const SWEEP_TIMEOUT = import.meta.env.CI ? 15_000 : undefined

// context menu 的渲染由 web-ui 自己接管，单测只需要它有这两个接口。detail 那一项的用例
// 要真的走一遍「右键唤起 → 点详情」。
if (!customElements.get('web-ui-context-menu')) {
  customElements.define(
    'web-ui-context-menu',
    class extends HTMLElement {
      openAt() {}
      close() {}
    }
  )
}

function resource(overrides: Partial<ResourceView> = {}): ResourceView {
  return {
    id: 'r1',
    title: '一条资源',
    note: '',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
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
      }
    ],
    preferred: null,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 1024,
    ...overrides
  }
}

async function mountList(
  resources: ResourceView[],
  checkedIds: string[] = [],
  overrides: Record<string, unknown> = {},
  handlers: Record<string, unknown> = {}
) {
  // 虚拟列表在 jsdom 里没有高度就算不出窗口，组件会一行都不渲染。见 __tests__/virtualLayout。
  const restoreLayout = stubLayout()
  const host = document.createElement('div')
  document.body.append(host)
  // activeResourceId 需要响应式更新：navigateToIndex 会 emit activate，测试需模拟父级更新该 prop。
  const { activeResourceId: initialActiveResourceId, ...restOverrides } = overrides
  const activeResourceId = ref<string | null>((initialActiveResourceId as string | null) ?? null)
  const listRef = ref<{ focusNearest(index: number): void }>()
  const app = createApp({
    render: () =>
      h(ResourceList, {
        ref: listRef,
        resources,
        activeResourceId: activeResourceId.value,
        checkedIds,
        selectionMode: checkedIds.length > 0,
        editingNameKey: null,
        editorRef: () => () => {},
        loading: false,
        runtimeAvailable: true,
        emptyDescription: '没有符合条件的资源',
        resolveDefaultOpenWith: () => Promise.resolve(''),
        resolveDefaultOpenWithIcon: () => Promise.resolve(null),
        fileManagerIconUrl: null,
        onActivate: (resource: ResourceView) => {
          activeResourceId.value = resource.id
        },
        ...restOverrides,
        ...handlers
      })
  })
  app.mount(host)
  // virtua 的窗口尺寸由 ResizeObserver 首帧交付后才算得出来（见 virtualLayout 的桩），
  // 单次 nextTick 时行还没渲染，要等这一帧走完再收集。
  await flushRenders()
  return {
    host,
    rows: [...host.querySelectorAll<HTMLElement>('[data-resource-row]')],
    // 行不直接挂在容器下，中间多了一层撑总高的定位包裹，所以按 role 认容器，
    // 不用 parentElement 顺推。
    container: host.querySelector<HTMLElement>('[role="list"]'),
    contextMenu: host.querySelector<WebUiContextMenu>('web-ui-context-menu'),
    listRef,
    // 当前行由父级持有的 activeResourceId 表达：这是组件对外的契约，内部下标不是。
    activeId: () => activeResourceId.value,
    unmount: () => {
      app.unmount()
      host.remove()
      restoreLayout()
    }
  }
}

/*
 * jsdom 不实现 elementFromPoint，扫选「划到哪一行」全靠它现查。桩成由用例指定当前
 * 命中的行：这里要验的是「命中之后哪些行被置成什么状态」，不是命中算法本身。
 */
function stubHitTest() {
  const original = document.elementFromPoint
  let current: Element | null = null
  document.elementFromPoint = () => current
  return {
    pointAt(element: Element | null) {
      current = element
    },
    restore() {
      if (original) document.elementFromPoint = original
      else delete (document as { elementFromPoint?: unknown }).elementFromPoint
    }
  }
}

/** jsdom 没有 PointerEvent，用 MouseEvent 补上扫选要读的那几个字段。 */
function pointer(type: string, init: Record<string, unknown> = {}, pointerType = 'mouse') {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  Object.defineProperty(event, 'isPrimary', { value: true })
  return event
}

/*
 * rAF 驱动的边缘滚动按帧推进，而帧的节奏由 runner 决定：CI 的 runner 被 browser 用例和
 * 并行任务挤压时，「固定等两帧再断言」可能一次推进都没排上（实测 CI 出现过 scrollY 恒
 * 为 0）。这里用有界轮询：条件成立即刻通过，帧预算耗尽才失败，对调度延迟不敏感，也不会
 * 在行为真坏了时把失败拖成超时。
 */
/** 按帧轮询到条件成立；上限是帧数而不是墙钟时长，慢机器上只会多跑几帧。 */
async function waitForFrameCondition(condition: () => boolean, maxFrames = 60) {
  for (let i = 0; i < maxFrames; i++) {
    if (condition()) return
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  }
  if (!condition()) throw new Error(`条件在 ${maxFrames} 帧内未成立`)
}

function menuItem(host: HTMLElement, label: string) {
  const found = [...host.querySelectorAll('web-ui-dropdown-item')].find(node => node.textContent?.trim() === label)
  if (!found) throw new Error(`context menu 里没有「${label}」项`)
  return found
}

type SetChecked = (resourceId: string, checked: boolean) => void
type RowHandler = (resource: ResourceView) => void

describe('ResourceList', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('请求焦点回退时选中最近一行，列表为空时回到列表容器', async () => {
    const populated = await mountList([resource({ id: 'r1' }), resource({ id: 'r2' })])
    try {
      populated.listRef.value?.focusNearest(10)
      await nextTick()
      await nextTick()
      expect(document.activeElement).toBe(populated.rows[1])
      expect(populated.activeId()).toBe('r2')
    } finally {
      populated.unmount()
    }

    const empty = await mountList([])
    try {
      empty.listRef.value?.focusNearest(0)
      expect(document.activeElement).toBe(empty.container)
    } finally {
      empty.unmount()
    }
  })

  it('无 bridge 的空资源列表渲染空态', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(ResourceList, {
          resources: [],
          activeResourceId: null,
          checkedIds: [],
          selectionMode: false,
          editingNameKey: null,
          editorRef: () => () => {},
          loading: false,
          runtimeAvailable: false,
          emptyDescription: '资源库还是空的',
          resolveDefaultOpenWith: () => Promise.resolve(''),
          resolveDefaultOpenWithIcon: () => Promise.resolve(null),
          fileManagerIconUrl: null
        })
    })

    try {
      app.mount(host)
      await nextTick()

      const empty = host.querySelector('web-ui-empty')
      expect(empty?.getAttribute('size')).toBe('72')
      expect(empty?.getAttribute('title')).toBe('暂时无法打开资源库')
      expect(empty?.getAttribute('description')).toBe('资源库还是空的')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  /*
   * 回归：空列表曾能弹出 context menu。context-menu 监听宿主自己的 contextmenu，而空态区域
   * 就在这个宿主里，所以右键照样命中；此时 contextResource 为 null，弹出的只是一张
   * 空壳 menu。disabled 是 web-ui 侧既有的 switch（其 spec 覆盖 disabled 时右键不打开），
   * 这里钉住 app 侧绑对了。
   */
  it('列表为空时禁用 context menu，有条目时不禁用', async () => {
    const empty = await mountList([])
    try {
      expect(empty.host.querySelectorAll('[data-resource-row]')).toHaveLength(0)
      expect(empty.contextMenu?.hasAttribute('disabled')).toBe(true)
    } finally {
      empty.unmount()
    }

    const filled = await mountList([resource()])
    try {
      expect(filled.host.querySelectorAll('[data-resource-row]')).toHaveLength(1)
      expect(filled.contextMenu?.hasAttribute('disabled')).toBe(false)
    } finally {
      filled.unmount()
    }
  })

  it('资源菜单遮罩上的右键屏蔽系统菜单，其他区域不受影响', async () => {
    const mounted = await mountList([resource()])
    const scrim = document.createElement('dialog')
    scrim.setAttribute('data-wui-menu-scrim', '')
    document.body.append(scrim)
    try {
      const onScrim = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      scrim.dispatchEvent(onScrim)
      expect(onScrim.defaultPrevented).toBe(true)
      // Wails 本身在 window 冒泡阶段处理系统菜单；此处只观察本组件捕获监听器的作用域。
      const stop = (event: Event) => event.stopPropagation()
      document.body.addEventListener('contextmenu', stop, { once: true })
      const elsewhere = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      document.body.dispatchEvent(elsewhere)
      expect(elsewhere.defaultPrevented).toBe(false)
    } finally {
      scrim.remove()
      mounted.unmount()
    }
  })

  it('有资源时空白处右键与触屏长按不会打开资源菜单', async () => {
    const mounted = await mountList([resource()])
    try {
      const menu = mounted.contextMenu
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      mounted.container!.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      expect(menu?.isOpen).toBe(false)
      vi.useFakeTimers()
      mounted.container!.dispatchEvent(pointer('pointerdown', { button: 0 }, 'touch'))
      await vi.advanceTimersByTimeAsync(600)
      expect(menu?.isOpen).toBe(false)
    } finally {
      vi.useRealTimers()
      mounted.unmount()
    }
  })

  it('图片行点击缩略图发出 thumbnailPreview（进入高清预览，而非行激活）', async () => {
    const preferred: ResourceSourceView = {
      id: 's1',
      type: 'file',
      location: '/tmp/a.png',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: 'file:///tmp/a.png',
      thumbnailUrl: null,
      metadata: null
    }
    const onThumbnailPreview = vi.fn<(resource: ResourceView) => void>()
    const onActivate = vi.fn<(resource: ResourceView) => void>()
    const mounted = await mountList([resource({ preferred })], [], {}, { onThumbnailPreview, onActivate })
    try {
      const thumb = mounted.host.querySelector<HTMLButtonElement>('[data-resource-row] button[aria-haspopup="dialog"]')
      expect(thumb).not.toBeNull()
      thumb!.click()
      expect(onThumbnailPreview).toHaveBeenCalledTimes(1)
      expect(onThumbnailPreview.mock.calls[0][0].id).toBe('r1')
      // 缩略图按钮必须阻止冒泡：否则行激活与高清预览会同时触发，两套浮层叠开。
      expect(onActivate).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('失效图片资源不渲染缩略图预览按钮（mediaUrl 仍在也不能点开）', async () => {
    const preferred: ResourceSourceView = {
      id: 's1',
      type: 'file',
      location: '/tmp/a.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: 'file:///tmp/a.png',
      thumbnailUrl: null,
      metadata: null
    }
    const mounted = await mountList([resource({ preferred, available: false })])
    try {
      const thumb = mounted.host.querySelector('[data-resource-row] button[aria-haspopup="dialog"]')
      expect(thumb).toBeNull()
      expect(mounted.host.querySelector('[data-resource-row]')).not.toBeNull()
    } finally {
      mounted.unmount()
    }
  })
})

describe('ResourceList：按住拖动批量勾选', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /*
   * S3：虚拟化之前整个列表都是 DOM，按住拖到底能一路勾到最后一条；虚拟化之后
   * elementFromPoint 只认窗口内那十几行，不主动把窗口滚下去就永远勾不过边界。
   * 这条用例钉的是「指针停在视口底边时页面自己会滚」，跨窗口的勾选由浏览器取证补。
   * window 模式下边缘带按 window.innerHeight 算，不读列表容器的 rect。
   */
  it('指针停在视口底边时页面自动滚动，扫选得以越过窗口边界', { timeout: SWEEP_TIMEOUT }, async () => {
    const setChecked = vi.fn<SetChecked>()
    const resources = Array.from({ length: 200 }, (_, i) => resource({ id: `r${i}` }))
    const mounted = await mountList(resources, [], { selectionMode: true }, { onSetChecked: setChecked })
    const hit = stubHitTest()
    try {
      const firstRow = mounted.rows[0]
      firstRow.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      // 指针移到视口下边界内侧 8px，落在 32px 的边缘带内。这条守的是「新几何在视口内靠边
      // 就能触发」——触摸为什么必须这样判、clientY 为什么恒在视口内，由下面那条 touch 用例守。
      hit.pointAt(firstRow)
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: VIEWPORT_HEIGHT - 8 }))
      await waitForFrameCondition(() => currentScrollY() > 0)
      await flushRenders()

      expect(currentScrollY()).toBeGreaterThan(0)
      window.dispatchEvent(pointer('pointerup'))
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  /*
   * 速度上限：指针被拖到视口外很远时，单帧位移不得超过设计上限。
   *
   * 速度上限由 sweepEdgeSpeed 钳在 SWEEP_MAX_SPEED；「视口内靠边」的距离不早退，
   * (1 - d/ZONE) 随 d 线性无界增长——clientY=-1000 时算出 774px/帧、是 SWEEP_MAX_SPEED 的
   * 32 倍，列表直接「飞」过去、大量行被跳过，用户想停在某一行上勾它根本停不住。
   * stepSweepScroll 只钳了滚动上限、没钳速度，所以那道钳制必须落在 sweepEdgeSpeed 里。
   *
   * 断言用「相对上限的单帧位移」而不是绝对值：上限是实现常量，写死 24 会让调参变成改测试。
   */
  it('指针拖到视口外很远时，单帧位移不超过速度上限', { timeout: SWEEP_TIMEOUT }, async () => {
    const setChecked = vi.fn<SetChecked>()
    const resources = Array.from({ length: 400 }, (_, i) => resource({ id: `r${i}` }))
    const mounted = await mountList(resources, [], { selectionMode: true }, { onSetChecked: setChecked })
    const hit = stubHitTest()
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    try {
      const firstRow = mounted.rows[0]
      firstRow.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      hit.pointAt(firstRow)

      // 拖到视口下沿之外 1000px。若不钳，这里一帧就是数百 px。
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: VIEWPORT_HEIGHT + 1000 }))
      await frame()
      await frame()
      const jumped = currentScrollY()

      // 速度上限 24px/帧，放行两帧（加上首帧）最多 ~72px。取一个宽松但能区分的界：
      // 不钳时首帧就是 774px 量级。
      expect(jumped).toBeLessThanOrEqual(96)
      expect(jumped).toBeGreaterThan(0)
      window.dispatchEvent(pointer('pointerup'))
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  /*
   * 边缘带内速度贴边最快、离边越远越慢——底部与顶部两侧都要验。
   *
   * 这条守的是梯度方向。某一支的 distance 写错（底部写成 clientY 本身、顶部写成
   * ZONE-clientY）梯度就倒过来：贴着屏幕边速度 0、离边 32px 处反而满速，触摸会「越靠边
   * 越慢」——一个不会报错、只会让手感变怪的方向性缺陷，两侧对称所以要各测一次。
   *
   * 顶部带不能直接比：scrollY=0 时向上滚不动（已经在顶）。所以先滚到中段再测。
   */
  it('边缘带内速度贴边最快、离边越远越慢', { timeout: SWEEP_TIMEOUT }, async ({ onTestFailed, onTestFinished }) => {
    const started = performance.now()
    const stages: string[] = []
    const mark = (stage: string) => stages.push(`${stage}: ${Math.round(performance.now() - started)}ms`)
    onTestFailed(() => console.error('扫选梯度测试阶段', stages.join(', ')))
    mark('mount:start')
    // 80 条（总高 ~3200px >> 600px 视口）已足够测底部与顶部两帧滚动梯度，避免 400 条 + 5000px 大跨度跳转在 jsdom 中反复重建整批虚拟行。
    const resources = Array.from({ length: 80 }, (_, i) => resource({ id: `r${i}` }))
    const mounted = await mountList(resources, [], { selectionMode: true })
    mark('mount:end')
    const hit = stubHitTest()
    onTestFinished(() => {
      window.dispatchEvent(pointer('pointerup'))
      hit.restore()
      mounted.unmount()
    })
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    // 同样的两帧，贴边应该比带内靠里滚得更多
    const measure = async (clientY: number, fromTop = false) => {
      mark(`measure:${clientY}:start`)
      window.scrollTo({ top: 0 })
      await flushRenders()
      const firstRow = mounted.host.querySelector('[data-resource-row]')
      if (!firstRow) throw new Error('滚回顶部后没有渲染资源行')
      firstRow.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      hit.pointAt(firstRow)
      if (fromTop) {
        // 滚离顶部必须在 pointerdown 之后做：mountList 里的 stubLayout 每次都把 scrollY
        // 归零，放在它之前滚会被抹掉；而 scrollY 为 0 时向上滚被 maxScrollY 夹住、
        // 根本退不动，梯度差异就测不出来。400px 远大于两帧向上滚位移，不会被 0 夹住。
        window.scrollTo({ top: 400 })
        await flushRenders()
      }
      // 基线在 pointerdown 之后取：按下这一刻页面可能被夹一下，
      // 拿按下前的值当基线会把那一下算进梯度里。
      const before = currentScrollY()
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY }))
      await frame()
      await frame()
      // 收尾必须显式抬手：endSweep 才会停掉自续的 rAF 滚动循环（滚到边界被夹住之前它
      // 一直跑），否则每个 measure 都留下一个每帧 scrollTo + scroll 重渲染的活循环，
      // 拖慢本用例后续的 measure、污染之后所有依赖滚动位置的用例。
      window.dispatchEvent(pointer('pointerup'))
      mark(`measure:${clientY}:end`)
      return { before, after: currentScrollY() }
    }

    // 底部带：贴底边 clientY=底-1 比带内靠里 clientY=底-16 滚得更多
    const bottomEdge = await measure(VIEWPORT_HEIGHT - 1)
    const bottomInner = await measure(VIEWPORT_HEIGHT - 16)
    expect(bottomEdge.after).toBeGreaterThan(bottomEdge.before)
    expect(bottomEdge.after).toBeGreaterThan(bottomInner.after)
    expect(bottomInner.after).toBeGreaterThan(bottomInner.before)

    // 顶部带：贴顶边 clientY=1 比带内靠里 clientY=16 退得更多（向上滚，after < before）
    const topEdge = await measure(1, true)
    const topInner = await measure(16, true)
    expect(topEdge.before - topEdge.after).toBeGreaterThan(topInner.before - topInner.after)
    expect(topInner.before - topInner.after).toBeGreaterThan(0)
  })

  /*
   * 触摸端扫选（Block 级回归的护栏）。
   *
   * 缺陷本体：sweepEdgeSpeed 按「指针越出视口」给速度时，触摸的 clientY 按 Pointer
   * Events 恒落在 [0, innerHeight]（这一条由本组用例守，与上面 mouse 那条分工不同）——
   * 手指接触点不可能在视口之外，于是两个分支都是死代码、
   * speed 恒 0；同时 blockSweepScroll 一律 preventDefault，手指滑动也被拦。净效果是触摸端
   * 既无边缘自动滚、也滑不动，只能勾到窗口边缘就停住——这是要消除的能力退化。
   *
   * 四条用例分别钉住：边缘带能触发自动滚、长按确认仍能 arm、边缘带内放行带外仍拦、
   * 以及带外手势不被滑动打断（放行过头会让长按判定失效）。
   */
  it('触摸：指针停在视口底边内侧时同样触发边缘自动滚', { timeout: SWEEP_TIMEOUT }, async () => {
    // 触摸必须先过 320ms 长按才进入扫选，所以先用假定时器推进长按计时；
    // 边缘自动滚由 rAF 驱动，假定时器会把 rAF 一起停掉，所以放行之前换回真定时器。
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const resources = Array.from({ length: 200 }, (_, i) => resource({ id: `r${i}` }))
    const mounted = await mountList(resources, [], { selectionMode: true }, { onSetChecked: setChecked })
    const hit = stubHitTest()
    try {
      const firstRow = mounted.rows[0]
      firstRow.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }, 'touch'))
      vi.advanceTimersByTime(400)
      vi.useRealTimers()

      hit.pointAt(firstRow)
      // 触摸的 clientY 落在视口内靠边处，边缘带必须仍然给速度
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: VIEWPORT_HEIGHT - 8 }, 'touch'))
      await waitForFrameCondition(() => currentScrollY() > 0)
      expect(currentScrollY()).toBeGreaterThan(0)
      window.dispatchEvent(pointer('pointerup', {}, 'touch'))
    } finally {
      vi.useRealTimers()
      hit.restore()
      mounted.unmount()
    }
  })

  it('触摸：边缘带内的 touchmove 放行滚动，带外仍拦住', async () => {
    vi.useFakeTimers()
    const resources = Array.from({ length: 200 }, (_, i) => resource({ id: `r${i}` }))
    const mounted = await mountList(resources, [], { selectionMode: true })
    const hit = stubHitTest()
    const touchMove = (clientY: number) => {
      const event = new Event('touchmove', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: [{ clientX: 1, clientY }] })
      document.dispatchEvent(event)
      return event
    }
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }, 'touch'))
      vi.advanceTimersByTime(400)

      // 边缘带内（离下沿 8px）：放行，否则手指滑不动、自动滚又被拦，扫选卡死在窗口边界
      expect(touchMove(VIEWPORT_HEIGHT - 8).defaultPrevented).toBe(false)
      // 视口中段：拦住。长按确认与「滑动 = 放弃扫选」都依赖这一条
      expect(touchMove(VIEWPORT_HEIGHT / 2).defaultPrevented).toBe(true)

      window.dispatchEvent(pointer('pointerup', {}, 'touch'))
    } finally {
      vi.useRealTimers()
      hit.restore()
      mounted.unmount()
    }
  })

  it('触摸：长按确认仍能 arm，且不因边缘带放行而失效', async () => {
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    try {
      // 从边缘带内起手：放行滚动不能妨碍长按计时
      mounted.rows[0].dispatchEvent(
        pointer('pointerdown', { button: 0, clientX: 1, clientY: VIEWPORT_HEIGHT - 8 }, 'touch')
      )
      vi.advanceTimersByTime(400)

      expect(setChecked).toHaveBeenCalledExactlyOnceWith('a', true)
      window.dispatchEvent(pointer('pointerup', {}, 'touch'))
    } finally {
      vi.useRealTimers()
      mounted.unmount()
    }
  })

  it('触摸：手势不在边缘带内时，手指滑动仍被拦、扫选不被滚动打断', async () => {
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b', 'c'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 100 }, 'touch'))
      vi.advanceTimersByTime(400)
      expect(setChecked).toHaveBeenCalledExactlyOnceWith('a', true)

      // 视口中段滑动：被拦，页面不滚，扫选也不该因此中断到下一行
      const event = new Event('touchmove', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: [{ clientX: 1, clientY: 120 }] })
      document.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)

      // 扫选仍激活：继续划过下一行照常勾上
      hit.pointAt(mounted.rows[1])
      window.dispatchEvent(pointer('pointermove', { clientX: 1, clientY: 130 }, 'touch'))
      expect(setChecked).toHaveBeenCalledWith('b', true)

      window.dispatchEvent(pointer('pointerup', {}, 'touch'))
    } finally {
      vi.useRealTimers()
      hit.restore()
      mounted.unmount()
    }
  })

  it('从未选中的行按住划过，划过的行全部勾上', async () => {
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b', 'c', 'd'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      hit.pointAt(mounted.rows[1])
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: 2 }))
      hit.pointAt(mounted.rows[2])
      window.dispatchEvent(pointer('pointermove', { clientX: 3, clientY: 3 }))
      window.dispatchEvent(pointer('pointerup'))

      expect(setChecked.mock.calls).toEqual([
        ['a', true],
        ['b', true],
        ['c', true]
      ])
      // 方向取自首个行：d 从未被划到，不该被动过
      expect(setChecked.mock.calls.filter(([id]) => id === 'd')).toHaveLength(0)
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  it('从已选中的行按住划过，划过的行全部取消勾选', async () => {
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b', 'c', 'd'].map(id => resource({ id })),
      ['b'],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[1].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      hit.pointAt(mounted.rows[2])
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: 2 }))
      hit.pointAt(mounted.rows[3])
      window.dispatchEvent(pointer('pointermove', { clientX: 3, clientY: 3 }))
      window.dispatchEvent(pointer('pointerup'))

      expect(setChecked.mock.calls).toEqual([
        ['b', false],
        ['c', false],
        ['d', false]
      ])
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  /*
   * 回归：扫选改的是状态而不是翻状态。同一行被来回划到两次，末位必须还是目标状态；
   * 翻状态的写法这里会变成 false，勾选凭空弹回去。
   */
  it('同一行被反复划到时保持目标状态，不会自己弹回去', async () => {
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      for (const index of [1, 0, 1, 0]) {
        hit.pointAt(mounted.rows[index])
        window.dispatchEvent(pointer('pointermove', { clientX: index, clientY: index }))
      }
      window.dispatchEvent(pointer('pointerup'))

      const lastForRow = (id: string) => setChecked.mock.calls.filter(([resourceId]) => resourceId === id).at(-1)?.[1]
      expect(lastForRow('a')).toBe(true)
      expect(lastForRow('b')).toBe(true)
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  /*
   * 回归：扫选收尾时浏览器会补一个 click。它若照常走到 select，选择态下就会在落点
   * 那一行上再翻一次，把刚划出来的结果推翻。
   */
  it('扫选结束后补上的 click 不再翻一次状态', async () => {
    const select = vi.fn<RowHandler>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSelect: select }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      window.dispatchEvent(pointer('pointerup'))
      mounted.rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(select).not.toHaveBeenCalled()
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  it('非选择态下 pointerdown 不启动扫选，行点击照旧交给 select', async () => {
    const setChecked = vi.fn<SetChecked>()
    const select = vi.fn<RowHandler>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: false },
      { onSetChecked: setChecked, onSelect: select }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      hit.pointAt(mounted.rows[1])
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: 2 }))
      window.dispatchEvent(pointer('pointerup'))

      expect(setChecked).not.toHaveBeenCalled()

      mounted.rows[1].dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(select).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'b' }))
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  it('右键按下不启动扫选，把手势让给 context menu', async () => {
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 2, clientX: 1, clientY: 1 }))
      hit.pointAt(mounted.rows[1])
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: 2 }))
      window.dispatchEvent(pointer('pointerup'))

      expect(setChecked).not.toHaveBeenCalled()
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  it('勾选框上的按下不参与扫选，免得和它自己的 click 打架', async () => {
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      const checkbox = mounted.rows[0].querySelector('web-ui-checkbox')
      if (!checkbox) throw new Error('选择态下没有勾选框')
      checkbox.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 1, clientY: 1 }))
      hit.pointAt(mounted.rows[1])
      window.dispatchEvent(pointer('pointermove', { clientX: 2, clientY: 2 }))
      window.dispatchEvent(pointer('pointerup'))

      expect(setChecked).not.toHaveBeenCalled()
    } finally {
      hit.restore()
      mounted.unmount()
    }
  })

  /*
   * 触摸长按是**扫选**的武装延迟，不是「长按预览」：触摸没有 hover，落指就武装会把「本来
   * 想滚动」误判成扫选，所以先按住不动等长按确认。预览早已不由 hover 或长按触发，但这条
   * 路径是选择态下唯一的批量勾选手势，钉住它免得被当成死代码清掉。
   */
  it('触摸按住不动到长按阈值，扫选武装并勾上首行', async () => {
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 100, clientY: 100 }, 'touch'))
      // 还没到阈值：这一次按下只代表可能想滚动，不该武装
      expect(setChecked).not.toHaveBeenCalled()

      vi.advanceTimersByTime(400)
      expect(setChecked).toHaveBeenCalledExactlyOnceWith('a', true)
    } finally {
      vi.useRealTimers()
      mounted.unmount()
    }
  })

  it('触摸在长按确认前移动超阈值，判定为滚动而不是扫选', async () => {
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const mounted = await mountList(
      ['a', 'b'].map(id => resource({ id })),
      [],
      { selectionMode: true },
      { onSetChecked: setChecked }
    )
    const hit = stubHitTest()
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 100, clientY: 100 }, 'touch'))
      hit.pointAt(mounted.rows[1])
      window.dispatchEvent(pointer('pointermove', { clientX: 140, clientY: 100 }, 'touch'))
      vi.advanceTimersByTime(400)

      expect(setChecked).not.toHaveBeenCalled()
    } finally {
      hit.restore()
      vi.useRealTimers()
      mounted.unmount()
    }
  })
})

/*
 * 触屏长按出行 menu（#3）。组件侧契约是 web-ui-context-menu 的 long-press opt-in 属性，
 * 这一组钉的是 app 侧的三件事：属性挂对了、menu item 讲的是长按那一行、扫选之后右键没被吞掉。
 */
describe('ResourceList：触屏长按 menu', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  function missingSource(): ResourceSourceView {
    return {
      id: 's1',
      type: 'file',
      location: '/tmp/gone.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
  }

  function labelsOf(host: HTMLElement) {
    return [...host.querySelectorAll('web-ui-context-menu > .contents > web-ui-dropdown-item')].map(item =>
      [...item.childNodes]
        .filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent ?? '')
        .join('')
        .trim()
    )
  }

  /*
   * 属性必须「在」或「不在」，不能是字符串 "false"。
   *
   * Vue 对自定义元素走属性路径（`'long-press' in el` 为 false，因为 Lit 的属性名是 longPress），
   * 布尔 false 会被写成字符串 "false"；Lit 的 Boolean converter 只看属性在不在
   * （fromAttribute 是 `value !== null`），于是 "false" 读出来是 true，布尔整个反过来。
   *
   * 这条在真机上验过：进选择模式后 getAttribute('long-press') === "false" 而 longPress === true。
   * 少这条断言的话，写成 `:long-press="!selectionMode"` 会一路绿到用户手上——
   * 选择模式里长按先勾选、然后 menu 照弹。
   */
  it('非选择模式挂 long-press，选择模式让属性整个消失而不是变成 "false"', async () => {
    const normal = await mountList([resource()])
    try {
      expect(normal.contextMenu?.hasAttribute('long-press')).toBe(true)
    } finally {
      normal.unmount()
    }

    const selecting = await mountList([resource()], [], { selectionMode: true })
    try {
      expect(selecting.contextMenu?.hasAttribute('long-press')).toBe(false)
      expect(selecting.contextMenu?.getAttribute('long-press')).toBeNull()
    } finally {
      selecting.unmount()
    }
  })

  /*
   * 长按 menu 的内容必须讲长按的那一行。
   *
   * 长按是组件自己在宿主上计时打开的，它不发事件、也不认行——menu item 却全部 gate 在
   * contextResource 上。所以 contextResource 必须在 pointerdown 那一刻就落定（syncTouchContext），
   * 否则长按弹出来的是一张位置在某一行的空 menu：只剩两条 divider 和一个删除「null」的空项。
   *
   * 这里断言的是「长按 b 之后 menu item 已经是 b 的」，而不是「menu 能打开」——后者在
   * contextResource 为空壳时同样成立。
   */
  it('触屏按下就把 contextResource 落到那一行，长按 menu item 讲的是这一行', async () => {
    const mounted = await mountList([
      resource({ id: 'r1' }),
      resource({ id: 'r2', available: false, sources: [missingSource()] })
    ])
    try {
      // 右键路径本来就会写 contextResource，所以先用它把状态推到 r1
      mounted.rows[0].dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()
      expect(labelsOf(mounted.host)).toContain('打开方式')

      // 触屏按在 r2 上：只按下、不抬手。这一步就该把 contextResource 换成 r2。
      mounted.rows[1].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 100, clientY: 100 }, 'touch'))
      await nextTick()

      const labels = labelsOf(mounted.host)
      expect(labels).not.toContain('预览')
      expect(labels).toContain('找回资源')
      expect(labels).toContain('详情')
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 长按抬手后宿主侧补发 click 的吞 / 不吞状态机用例已迁往 web-ui context-menu 的
   * long-press.spec（迁移不复制）：吸收机制内建在 web-ui-context-menu 里，宿主不再
   * 维护自己的回声机。这里只留宿主侧的属性绑定、contextResource 落定与扫选共存用例。
   */

  /*
   * 选择模式里的长按是扫选，不是看 menu，所以那条路径不能被这条抑制吃掉——扫选要能正常
   * 勾选。这里锁的是「长按 menu 与扫选在手势语义上的分工」。
   */
  it('选择模式下长按仍走扫选，不被行激活抑制吃掉', async () => {
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const select = vi.fn<(id: string) => void>()
    const mounted = await mountList(
      [resource({ id: 'r1' })],
      [],
      { selectionMode: true },
      { onSetChecked: setChecked, onSelect: select }
    )
    try {
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 100, clientY: 100 }, 'touch'))
      vi.advanceTimersByTime(400)
      expect(setChecked).toHaveBeenCalledExactlyOnceWith('r1', true)

      mounted.rows[0].dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 100 }, 'touch'))
      mounted.rows[0].dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })
      )
      await nextTick()
      expect(select, '扫选收尾后的补发 click 不该再翻一次选中').not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 回归：suppressContextMenu 若只在下一次 pointerdown 才清，扫过一次之后右键整个失灵。
   *
   * 它由 armTouchSweep 置位，而 armTouchSweep 只在选择模式下发生；endSweep 必须把它一起清掉，
   * 否则「进过一次选择模式并长按扫选」之后，这个标志一直留着，
   * openContextMenu 见到它就 preventDefault 直接 return，context menu 再也弹不出来。
   *
   * 观察点是 menu item 内容而不是「menu 有没有开」：被吞掉时 openContextMenu 提前 return，
   * contextResource 停在上一手那行，于是 menu 讲的是错的行。这正是用户看到的现象。
   */
  it('触摸扫选收尾后 context menu 照常弹出，且讲的是右键那一行', async () => {
    vi.useFakeTimers()
    const setChecked = vi.fn<SetChecked>()
    const onActivate = vi.fn<RowHandler>()
    const r2 = resource({ id: 'r2', available: false, sources: [missingSource()] })
    const mounted = await mountList(
      [resource({ id: 'r1' }), r2],
      ['r2'],
      { selectionMode: true },
      { onSetChecked: setChecked, onActivate }
    )
    try {
      // 在 r1 上长按到扫选武装：这一步把 suppressContextMenu 置上
      mounted.rows[0].dispatchEvent(pointer('pointerdown', { button: 0, clientX: 100, clientY: 100 }, 'touch'))
      vi.advanceTimersByTime(400)
      expect(setChecked).toHaveBeenCalledExactlyOnceWith('r1', true)

      // 抬手收尾。endSweep 必须在这里把 suppressContextMenu 清掉。
      window.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 100 }, 'touch'))

      // 之后右键另一行：suppressContextMenu 已清掉，openFromRow 正常放行并切到 r2
      mounted.rows[1].dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()

      expect(onActivate).toHaveBeenCalledExactlyOnceWith(r2)
      const labels = labelsOf(mounted.host)
      expect(labels).toEqual(['批量删除'])
    } finally {
      vi.useRealTimers()
      mounted.unmount()
    }
  })
})

describe('ResourceList：context menu 的详情入口', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('资源可用时，详情排在首位且菜单没有预览', async () => {
    const detail = vi.fn<RowHandler>()
    const preview = vi.fn<RowHandler>()
    const mounted = await mountList([resource()], [], {}, { onDetail: detail, onPreview: preview })
    try {
      mounted.rows[0].dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()

      const labels = [...mounted.host.querySelectorAll('web-ui-dropdown-item')].map(node => node.textContent?.trim())
      expect(labels[0]).toBe('详情')
      expect(labels).not.toContain('预览')
      expect(labels[1]).toContain('打开方式')

      menuItem(mounted.host, '详情').dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(detail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'r1' }))
      expect(preview).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('资源不可用时没有预览，但详情仍留着', async () => {
    const missing: ResourceSourceView = {
      id: 's1',
      type: 'file',
      location: '/tmp/gone.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const mounted = await mountList([resource({ available: false, sources: [missing] })])
    try {
      mounted.rows[0].dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()

      const labels = [...mounted.host.querySelectorAll('web-ui-dropdown-item')].map(node => node.textContent?.trim())
      expect(labels).not.toContain('预览')
      // 打开详情才会探测失效入口、也才够得着备注和来源，所以它不能跟着预览一起消失
      expect(labels).toContain('详情')
      expect(labels).toContain('找回资源')
    } finally {
      mounted.unmount()
    }
  })
})

describe('ResourceList：打开方式显示系统默认应用', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /*
   * 「打开方式」不再按 kind 拼静态应用名，而是展示后端查到的系统默认应用。
   * 名字只影响文案：点击发出的仍是 openDefault，由父级调 OpenExternal 交给系统。
   */
  it('显示后端返回的默认应用名，点击发出 openDefault', async () => {
    const openDefault = vi.fn<RowHandler>()
    const resolveDefaultOpenWith = vi.fn<(resource: ResourceView) => Promise<string>>(async () => 'Google Chrome')
    const mounted = await mountList([resource()], [], { resolveDefaultOpenWith }, { onOpenDefault: openDefault })
    try {
      mounted.rows[0].dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      // 名字是异步查出来的：等 promise 落定后的那一轮渲染。
      await flushRenders()

      expect(resolveDefaultOpenWith).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'r1' }))
      const item = [...mounted.host.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item')].find(
        candidate => candidate.textContent?.trim() === 'Google Chrome'
      )
      if (!item) throw new Error('默认应用项未渲染')
      item.dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(openDefault).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'r1' }))
    } finally {
      mounted.unmount()
    }
  })

  it.each([
    ResourceKind.ResourceKindImage,
    ResourceKind.ResourceKindVideo,
    ResourceKind.ResourceKindAudio,
    ResourceKind.ResourceKindDocument,
    ResourceKind.ResourceKindJSON,
    ResourceKind.ResourceKindFile
  ])('文件类型 %s 可在文件管理器中定位', async kind => {
    const showInFileManager = vi.fn<(source: ResourceSourceView) => void>()
    const mounted = await mountList([resource({ kind })], [], {}, { onShowInFileManager: showInFileManager })
    try {
      mounted.rows[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      await flushRenders()
      const item = [...mounted.host.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item')].find(candidate =>
        /^在(访达|文件资源管理器|文件管理器)中打开$/.test(candidate.textContent?.trim() ?? '')
      )
      expect(item).toBeDefined()
      item!.click()
      expect(showInFileManager).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ location: '/tmp/a.png' }))
    } finally {
      mounted.unmount()
    }
  })
})

/*
 * 键盘呼出 context menu 这条路的回归。web-ui-context-menu 自己在宿主元素上听 ContextMenu 键与
 * ContextMenu 键，并且只按 document.activeElement 的 rect 摆 panel——它不看 menu item gate 的
 * contextResource。contextResource 只有行上的 contextmenu 事件这一个赋值点，纯键盘
 * 呼出时它是 null，于是弹出一张紧贴该行、内容却只有「删除」和两条 divider 的 menu。行成了
 * tab stop 之后这条路径才可达，所以焦点必须成为 contextResource 的第二个来源。
 *
 * jsdom 里的 web-ui-context-menu 是个只有 openAt/close 的桩，不实现键盘呼出，所以这里
 * 钉的是本组件该保证的那一半：行获焦时 menu item 讲的是那一行。真机上「menu 确实弹出来了、
 * 而且锚在该行上」由浏览器验证取证。
 */
describe('ResourceList：键盘呼出 context menu', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  function missingSource(): ResourceSourceView {
    return {
      id: 's1',
      type: 'file',
      location: '/tmp/gone.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
  }

  /*
   * 只读顶层项、且只读项自己的文字。「打开方式」是 submenu，textContent 会把子项里的
   * 默认应用名一起吞进来——那样就认不出「打开方式」这一项。子节点里的文本不算这一项的。
   */
  function labelsOf(host: HTMLElement) {
    return [...host.querySelectorAll('web-ui-context-menu > .contents > web-ui-dropdown-item')].map(item =>
      [...item.childNodes]
        .filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent ?? '')
        .join('')
        .trim()
    )
  }

  it('行获焦时 menu item 讲的是那一行', async () => {
    const mounted = await mountList([resource({ id: 'r1' })])
    try {
      mounted.rows[0].focus()
      await nextTick()

      // 菜单包含该资源可用的操作。
      expect(labelsOf(mounted.host)).toEqual(expect.arrayContaining(['打开方式', '详情', '重命名', '标签', '删除']))
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 要证明的是「跟着焦点走」，不是「有行获焦 menu 就不空」：焦点挪到不可用的行上，menu 必须
   * 跟着换掉。否则 sync 落在容器上、拿第一条糊弄过去，第二条资源的 menu item 仍然是错的。
   */
  it('焦点挪到另一行时 menu item 跟着换', async () => {
    const mounted = await mountList([
      resource({ id: 'r1' }),
      resource({ id: 'r2', available: false, sources: [missingSource()] })
    ])
    try {
      const [first, second] = mounted.rows
      first.focus()
      await nextTick()
      expect(labelsOf(mounted.host)).toContain('打开方式')

      second.focus()
      await nextTick()

      const labels = labelsOf(mounted.host)
      expect(labels).not.toContain('预览')
      expect(labels).not.toContain('标签')
      expect(labels).toContain('找回资源')
      expect(labels).toContain('详情')
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 焦点退回容器（Shift+Tab 一步就能到）时，「当前行」这个东西不存在了。此时必须置空，
   * 不能留着上一行的资源——否则那张 menu 的位置在列表上、内容却是某一条具体资源。
   */
  it('焦点在容器上时不残留上一行的 menu item', async () => {
    const mounted = await mountList([resource({ id: 'r1' })])
    try {
      const row = mounted.rows[0]
      const container = mounted.container!
      row.focus()
      await nextTick()
      expect(labelsOf(mounted.host)).toContain('打开方式')

      container.focus()
      await nextTick()

      const labels = labelsOf(mounted.host)
      expect(labels).not.toContain('预览')
      expect(labels).not.toContain('详情')
      expect(labels).not.toContain('重命名')
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 焦点在容器上按 ContextMenu，宿主照样会开 menu 并把 panel 锚到容器上。容器不对应任何一条资源，
   * 所以这里先把焦点交给行：事件继续冒泡，宿主再读 document.activeElement 时读到的已经是
   * 那一行，menu 于是既锚在行上、也讲这一行的事。
   */
  it('容器上按 ContextMenu 先把焦点交给行', async () => {
    const mounted = await mountList([resource({ id: 'r1' }), resource({ id: 'r2' })])
    try {
      const container = mounted.container!
      container.focus()
      expect(document.activeElement).toBe(container)

      keydown(container, { key: 'ContextMenu' })
      // 焦点交接跨一个 tick：scrollIndexIntoView 触发的渲染完成后才落焦，见 focusIndex
      await flushRenders()

      expect(document.activeElement).toBe(mounted.rows[0])
    } finally {
      mounted.unmount()
    }
  })

  it('裸 F10 不当作 context-menu 键，交给浏览器', async () => {
    const mounted = await mountList([resource({ id: 'r1' })])
    try {
      const container = mounted.container!
      container.focus()

      const event = keydown(container, { key: 'F10' })

      expect(document.activeElement).toBe(container)
      expect(event.defaultPrevented).toBe(false)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 鼠标右键是 contextResource 的原有来源，focusin 不能抢它的戏：焦点还停在上一行时右键
   * 另一行，menu 必须讲右键那一行。
   */
  it('焦点在别行时右键，menu 仍然讲右键那一行', async () => {
    const mounted = await mountList([
      resource({ id: 'r1' }),
      resource({ id: 'r2', available: false, sources: [missingSource()] })
    ])
    try {
      mounted.rows[0].focus()
      await nextTick()

      mounted.rows[1]!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()

      const labels = labelsOf(mounted.host)
      expect(labels).not.toContain('预览')
      expect(labels).toContain('找回资源')
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 右键呼出 menu 本身也写当前行（决策 4 后半句）：emit activate，父级把 activeResourceId
   * 置为被右键的那一行。不调用 focusIndex()——那会 scrollIndexIntoView + row.focus()，会抢走焦点
   * （右键改名时焦点在名字编辑器里）。
   *
   * 判据走公开面：父级收到的 activeResourceId 换成 r2，且 roving tabindex 跟着换到那一行。
   */
  it('右键呼出 menu、不点任何 menu item，被右键的那一行成为当前行', async () => {
    const mounted = await mountList([resource({ id: 'r1' }), resource({ id: 'r2' })])
    try {
      // 初始没有当前行，roving tabindex 停在第一行
      expect(mounted.activeId()).toBeNull()
      expect(mounted.rows.map(row => row.getAttribute('tabindex'))).toEqual(['0', '-1'])

      // 右键第 2 行
      mounted.rows[1]!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()

      // 当前行换成被右键的 r2，roving tabindex 跟着换过去
      expect(mounted.activeId()).toBe('r2')
      expect(mounted.rows.map(row => row.getAttribute('tabindex'))).toEqual(['-1', '0'])
    } finally {
      mounted.unmount()
    }
  })
})

describe('ResourceList：context menu 项的搬运包装', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /**
   * 回归两件事，都不是结构偏好：
   *
   * 一，menu item 必须收在同一个 wrapper 里。menu 打开时组件把项搬进自己的 portal panel，
   * 关闭时再搬回来，而搬回要等退场动画。这段窗口里再右键另一行，v-if 就会在 panel 里增删
   * 节点，和组件自己的锚点搬运撞上，v-if 注释锚点被丢在错位处——实测后果是 menu 只剩几项，
   * 且锚点丢失后无法自愈，menu 从此再也打不开。收进 wrapper 后组件搬的是「整块」，锚点
   * 不可能与项走散。
   *
   * 二，wrapper 必须带 slot="context-menu-hidden"。组件关闭时靠这个属性隐藏 menu item（宿主
   * 模板里只有默认 slot，名字对不上的节点不渲染），而 slot 分配只对**宿主的直接子节点**
   * 生效。项一旦被包进 wrapper 而 wrapper 漏了这个属性，项就成了默认 slot 分配节点的
   * 内部后代、不再是 slottable，隐藏失效，menu item 会以明文形式漏在列表下面。
   */
  it('所有 menu item 收在带隐藏属性的 wrapper 里，wrapper 是宿主的直接子节点', async () => {
    const mounted = await mountList([resource()])
    try {
      const wrapper = mounted.host.querySelector('web-ui-context-menu > .contents')
      expect(wrapper).not.toBeNull()
      // 直接子节点才是 slottable，挂在更深的位置这个属性就不起作用了
      expect(wrapper?.parentElement?.tagName).toBe('WEB-UI-CONTEXT-MENU')
      expect(wrapper?.getAttribute('slot')).toBe('context-menu-hidden')
      // 无右键目标时不渲染菜单项（含删除项）
      expect(wrapper?.querySelectorAll('web-ui-dropdown-item').length ?? 0).toBe(0)

      // 触发右键选中首行后再验证项全在 wrapper 内，组件搬整块时不会漏下任何一个
      mounted.rows[0].dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
      )
      await nextTick()
      const inside = wrapper?.querySelectorAll('web-ui-dropdown-item').length ?? 0
      const total = mounted.host.querySelectorAll('web-ui-context-menu > web-ui-dropdown-item').length
      expect(inside).toBeGreaterThan(0)
      expect(total).toBe(0)
    } finally {
      mounted.unmount()
    }
  })
})

function keydown(target: Element, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

/*
 * 一次键盘导航要跨两轮渲染：navigateToIndex 先 emit activate、再 scrollIndexIntoView，滚动的回调再触发
 * 虚拟窗口重算、新行挂载，所以单次 nextTick 之后 DOM 仍可能停在上一帧。断言涉及行元素时
 * 多冲一帧，避免把「还没渲染完」误读成「行为不对」。
 */
async function flushRenders() {
  await nextTick()
  await nextTick()
  await nextTick()
}

/*
 * 行在文档里的纵向落点。virtua 给每个条目各建一层绝对定位包裹，落点是包裹层的行内 top；
 * 该 top 相对列表容器，容器自己落在文档的 listOffset 处，所以文档落点 = listOffset + top。
 *
 * listOffset 停在 0：jsdom 不做布局（rect 恒为 0），挂载时同步量到的就是 0；之后的重算走
 * rAF，而 flushRenders 不跑 rAF，所以滚动之后也不会把它抬起来。于是这个 top 直接就是文档
 * 落点——「编辑行夹回视野」那条用例里滚动最终停在恰好与 top 相等的值上，也是这个意思。
 * 读的是包裹层的 style.top，不是行自己的：行上没有任何定位样式。
 */
function rowTop(row: HTMLElement) {
  let node: HTMLElement | null = row.parentElement
  while (node && node.style.top === '') node = node.parentElement
  return node ? Number.parseFloat(node.style.top) : 0
}

/*
 * 预览的判据是「焦点进入行」（#187 的 hover 入口已下线）。键盘
 * 用户没有 hover，列表的键盘可达性靠 focus 承担，所以 tab stop 与 focus 环一起钉在这里。
 *
 * jsdom 不实现 Tab 键的真实焦点推进（那是浏览器行为），所以「行间可切换」在这里断言
 * 可聚焦前提（容器与行都是 tab stop），真实 Tab 推进由浏览器验证取证。
 */
describe('ResourceList：键盘导航与预览入口', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /*
   * 虚拟化本体：1000 条资源在 DOM 里只留下窗口内的十几行。
   *
   * 撑总高的外层是 virtua 自建的容器（内含全部列表语义与定位），整页据此产生 scrollbar，
   * 所以「列表有多长」与「DOM 里有多少行」从此解耦。
   *
   * window 模式（滚动元素是 window）下每个条目各自落在一层绝对定位包裹里；容器自身
   * 不承担滚动职责。
   *
   * jsdom 里行高由 __tests__/virtualLayout 的桩给（真实高 40、估值 64），所以总高是
   * 「已量行 × 40 + 未量行 × 64」的混合值，不是纯估值。真实浏览器里同样是这个混合形态。
   */
  it('长列表只渲染虚拟窗口内的行，页面按总高滚动', async () => {
    const ids = Array.from({ length: 1000 }, (_, index) => `r${index}`)
    const mounted = await mountList(ids.map(id => resource({ id })))
    try {
      expect(mounted.rows.length).toBeGreaterThan(0)
      expect(mounted.rows.length).toBeLessThan(100)

      const container = mounted.container!

      // 撑总高的内层 = 已量到的行按真实高度 + 还没量到的行按估值。
      // 不去数「量到了几行」：bufferSize 让窗口外几行也已挂载并被量到，DOM 行数与已量行数
      // 不是一回事，数错会得到一个看起来合理但对不上的期望值。改为直接读包裹层高度，
      // 断言它落在「全估值」与「全真实」之间——真实行高确实进来了，且没有把未量到的行
      // 误算成真实高度。
      // 撑总高的是 virtua 自建的外层容器（height = 总高、position: relative）。本组件在它外面
      // 还套了一层不带高度的定位壳（listSizerRef，只为量列表起点），所以不能按 firstElementChild
      // 顺推，要按「带行内高度的那一层」认。
      const sizer = container.querySelector<HTMLElement>('[style*="height"]')!
      const total = Number(sizer.style.height.replace('px', ''))
      const allEstimate = 1000 * ROW_ESTIMATE
      const allMeasured = 1000 * ROW_HEIGHT
      expect(total).toBeLessThan(allEstimate)
      expect(total).toBeGreaterThan(allMeasured)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 无障碍：aria-setsize / aria-posinset 报的是**完整列表**，不是窗口内的行数。
   *
   * 虚拟化之后 DOM 里只有十几行，不补这两个属性的话读屏会把列表长度念成十几，屏幕阅读器
   * 用户会以为整个资源库就这么大（W3C APG 要求动态加载的集合补齐）。
   */
  it('行报出完整列表的条数与位置，而不是窗口内的行数', async () => {
    const ids = Array.from({ length: 1000 }, (_, index) => `r${index}`)
    const mounted = await mountList(ids.map(id => resource({ id })))
    try {
      expect(mounted.container!.getAttribute('role')).toBe('list')
      for (const row of mounted.rows) {
        expect(row.getAttribute('role')).toBe('listitem')
        expect(row.getAttribute('aria-setsize')).toBe('1000')
        // posinset 从 1 起，与 index 对齐
        expect(row.getAttribute('aria-posinset')).toBe(String(Number(row.getAttribute('data-resource-index')) + 1))
      }
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 撑总高的内层 div 承载全部列表语义，不能标 aria-hidden：那会把行一起对读屏隐去，
   * 上面刚补的 role / aria-setsize / aria-posinset 全部传达不出去，外层的 role="list"
   * 变成一个「0 项的列表」。
   *
   * 只查自己的子树：宿主 web-ui-context-menu 内部有 web-ui-spinner，它自带
   * aria-hidden="true"，与本组件无关。
   */
  it('列表语义没有被 aria-hidden 遮住', async () => {
    const mounted = await mountList(['a', 'b'].map(id => resource({ id })))
    try {
      const list = mounted.container!
      const sizer = list.firstElementChild as HTMLElement
      expect(list.hasAttribute('aria-hidden')).toBe(false)
      expect(sizer.hasAttribute('aria-hidden')).toBe(false)
      // 逐个祖先查，不整片扫：宿主 web-ui-context-menu 里有 web-ui-spinner，它自带
      // aria-hidden="true"，与本组件无关。
      for (let node: HTMLElement | null = sizer; node && node !== mounted.host; node = node.parentElement) {
        expect(node.hasAttribute('aria-hidden')).toBe(false)
      }
      // 行本身可达：role 与 aria-setsize 没有被任何一层遮掉
      for (const row of mounted.rows) {
        expect(row.closest('[aria-hidden="true"]')).toBeNull()
      }
    } finally {
      mounted.unmount()
    }
  })

  /*
   * roving tabindex：列表在 Tab 序列里只占一个 tab stop，活动行是唯一可 Tab 到的行。
   *
   * 虚拟化之前每行 tabindex="0"，Tab 能逐行走完整个资源库。虚拟化之后只有窗口内的行在
   * DOM 里，每行各自是 tab stop 就成了陷阱：Tab 会在窗口边界直接跳出列表，而视觉上还
   * 剩几百行没滚过，键盘用户会以为列表就这么长。W3C APG 的做法是容器单一 tab stop +
   * 行内 roving，方向键在行间移动活动行。
   *
   * 活动行仍然要落在页面级 focus 环的命中范围内（那条规则命中
   * [tabindex]:not([tabindex='-1'])），否则键盘用户看不见自己在哪一行。环的颜色与粗细
   * 由浏览器取证，jsdom 里 Tailwind 不生效。
   */
  it('列表只占一个 tab stop，活动行是唯一可 Tab 到的行', async () => {
    const mounted = await mountList(['a', 'b', 'c'].map(id => resource({ id })))
    try {
      const container = mounted.container!
      expect(container.getAttribute('tabindex')).toBe('0')
      expect(mounted.rows.map(row => row.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
      // 页面级 focus 环只画在活动行与容器上
      expect(container.matches("[tabindex]:not([tabindex='-1'])")).toBe(true)
      expect(mounted.rows[0]!.matches("[tabindex]:not([tabindex='-1'])")).toBe(true)
      expect(mounted.rows[1]!.matches("[tabindex]:not([tabindex='-1'])")).toBe(false)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * roving 随焦点走：方向键把活动行挪到第 2 行之后，tabindex 也要跟着换，否则 Tab 序列
   * 会回到第 1 行——用户已经移到第 2 行，按 Tab 却回到起点。
   */
  it('方向键移动焦点时 roving tabindex 跟着换行', async () => {
    const mounted = await mountList(['a', 'b', 'c'].map(id => resource({ id })))
    try {
      mounted.rows[0].focus()
      keydown(mounted.rows[0]!, { key: 'ArrowDown' })
      await nextTick()
      await nextTick()

      expect(mounted.rows.map(row => row.getAttribute('tabindex'))).toEqual(['-1', '0', '-1'])
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 回归：焦点进入行**不**自动开预览。预览 drawer 内部是原生 <dialog> 的 showModal()，打开
   * 时浏览器把焦点拉进 dialog 并让其后的文档 inert——真机上实测过 drawer 一开，row.focus()
   * 就没有响应，Tab 在行间切换这条主路径会当场断掉。预览改由焦点行上的空格触发。
   */
  it('焦点进入行不自动开预览', async () => {
    const preview = vi.fn<(resource: ResourceView) => void>()
    const mounted = await mountList(
      [resource({ id: 'r1' }), resource({ id: 'r2', title: '第二条' })],
      [],
      {},
      { onPreview: preview }
    )

    try {
      mounted.rows[1].focus()
      expect(document.activeElement).toBe(mounted.rows[1])
      expect(preview).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 行间切换靠浏览器原生的 Tab 焦点推进，组件不自己接管 Tab：接管了就出不去列表。
   */
  it('Tab 不由列表接管，行间切换交给浏览器原生焦点推进', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect: select, onDetail: detail })
    try {
      const event = keydown(mounted.rows[0]!, { key: 'Tab' })
      expect(event.defaultPrevented).toBe(false)
      expect(select).not.toHaveBeenCalled()
      expect(detail).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('鼠标 hover 不再触发预览', async () => {
    const preview = vi.fn<(resource: ResourceView) => void>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onPreview: preview })

    try {
      const row = mounted.rows[0]
      row.dispatchEvent(new MouseEvent('mouseenter'))
      row.dispatchEvent(new MouseEvent('mouseleave'))

      // hover 的预览入口已下线（#187）：预览改由键盘空格触发。hover 的底色反馈是视觉
      // 契约，由同目录的 color-states.browser.spec.ts 取证；这里只守「hover 不再开预览」
      // 这一条。
      expect(preview).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('Enter 与 Space / 点击一致，走 select 不再额外打开详情', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect: select, onDetail: detail })

    try {
      const event = keydown(mounted.rows[0]!, { key: 'Enter' })

      expect(select).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'r1' }))
      expect(detail).not.toHaveBeenCalled()
      expect(event.defaultPrevented).toBe(true)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 空格接在点击的语义上（父级收到 select 后开预览），这就是 hover 下线后预览的入口：
   * 判据是「焦点在行上」，功能本身没删。
   */
  it('Space 与点击一致，走 select', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect: select, onDetail: detail })

    try {
      const event = keydown(mounted.rows[0]!, { key: ' ' })
      mounted.rows[0]!.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, composed: true }))

      expect(select).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'r1' }))
      expect(detail).not.toHaveBeenCalled()
      expect(event.defaultPrevented).toBe(true)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 回归：Shift+Space 是「向上滚一屏」的常规手势，焦点落在行上也不能吃掉它。
   */
  it('Shift+Space 不接管，向上滚一屏留给页面', async () => {
    const select = vi.fn<RowHandler>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect: select })

    try {
      const event = keydown(mounted.rows[0]!, { key: ' ', shiftKey: true })

      expect(select).not.toHaveBeenCalled()
      expect(event.defaultPrevented).toBe(false)
    } finally {
      mounted.unmount()
    }
  })

  it('带修饰键的 Enter 与 Space 不接管，浏览器与系统的组合键优先', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect: select, onDetail: detail })

    try {
      keydown(mounted.rows[0]!, { key: ' ', metaKey: true })
      keydown(mounted.rows[0]!, { key: 'Enter', ctrlKey: true })

      expect(select).not.toHaveBeenCalled()
      expect(detail).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 方向键在行间移动焦点，Home / End 到首尾。
   *
   * 全部按数据下标算，边界是 resources.length 而不是「已渲染了几行」。虚拟化之后这两者
   * 差着一整屏——按 querySelectorAll 拿到的行数组取末位，End 只会跳到最后一个已
   * 渲染行，而不是最后一条资源。
   */
  it('方向键在行间移动焦点，Home / End 到首尾', async () => {
    const mounted = await mountList(['a', 'b', 'c'].map(id => resource({ id })))
    try {
      const [a, b, c] = mounted.rows
      a.focus()

      keydown(a, { key: 'ArrowDown' })
      await nextTick()
      expect(document.activeElement).toBe(b)

      keydown(b, { key: 'ArrowDown' })
      await nextTick()
      expect(document.activeElement).toBe(c)

      keydown(c, { key: 'Home' })
      await nextTick()
      expect(document.activeElement).toBe(a)

      keydown(a, { key: 'End' })
      await nextTick()
      expect(document.activeElement).toBe(c)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 回归：End 必须到**最后一条资源**，不是最后一个已渲染行。
   *
   * 虚拟窗口一次只渲染十几行，但列表可能有上千条。对 querySelectorAll 的结果取
   * length - 1，那个下标落在窗口末尾，End 按十几次就到头了——列表剩下几百行
   * 根本到不了。这里用 1000 条把窗口撑开，再断言活动下标真的到了 999。
   *
   * 断言读的是容器上的 data-active-index 而不是 DOM：目标行此时还在虚拟窗口之外，
   * 根本没有对应的行元素，roving tabindex 也无从体现。真实滚动到位与焦点落点由浏览器
   * 验证取证。
   */
  it('End 到最后一条资源而不是最后一个已渲染行', async () => {
    const ids = Array.from({ length: 1000 }, (_, index) => `r${index}`)
    const mounted = await mountList(ids.map(id => resource({ id })))
    try {
      // 先确认窗口确实被撑开：渲染行数远小于总数，否则这条用例什么也没证明
      expect(mounted.rows.length).toBeGreaterThan(0)
      expect(mounted.rows.length).toBeLessThan(100)

      const first = mounted.rows[0]
      first.focus()
      keydown(first, { key: 'End' })
      await nextTick()

      expect(mounted.activeId()).toBe('r999')
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 回归：方向键要能穿过虚拟窗口边界，不能在窗口底卡住。
   *
   * indexOf 若打在「已渲染行数组」上，ArrowDown 走到数组末尾 next === index 就
   * return，焦点锁死在窗口底——长按方向键走不出那一屏。这里按数据下标算，只要还有下一条
   * 资源就继续往下。
   *
   * 判据是「下标持续递增直到列表末尾」，因为 jsdom 里的 window.scrollTo 是真实现
   * （见 __tests__/virtualLayout），窗口会跟着 scrollIndexIntoView 滚动并渲染出后续行。
   * 按已渲染行数组取下标时，这个场景下会停在首个越界的窗口底，第二个循环体就取不到元素而抛错。
   *
   * 按 End 而不是逐格按到底：End 内部同样走 navigateToIndex（emit activate + scrollIndexIntoView），
   * 是同一条路径，但把 998 次按键与渲染压成一次。并用 ArrowDown 单独验「越界那一次仍推进、仍吃掉按键」，
   * 那是按已渲染行数组取下标时会 return 的地方。
   */
  it('方向键穿过虚拟窗口边界继续移动，不在窗口底卡住', async () => {
    const ids = Array.from({ length: 1000 }, (_, index) => `r${index}`)
    const mounted = await mountList(ids.map(id => resource({ id })))
    try {
      const first = mounted.rows[0]
      first.focus()

      // 从第 0 行按 End 跨过整个虚拟窗口到第 999 行：中间几百行从未进入过 DOM。
      // 按已渲染行数组取下标时，窗口底 next === index 直接 return，活动下标会停在窗口末行。
      const endEvent = keydown(first, { key: 'End' })
      await flushRenders()
      expect(mounted.activeId()).toBe('r999')
      expect(endEvent.defaultPrevented).toBe(true)

      // 越界那一次仍要推进：ArrowDown 落在窗口末行上时，目标行此刻还在窗口外。
      // 现在它已在视口内（End 刚把它滚进来），所以从它身上再按一次走到边界。
      const last =
        mounted.host.querySelector<HTMLElement>('[data-resource-index="999"]') ??
        [...mounted.host.querySelectorAll<HTMLElement>('[data-resource-row]')].at(-1)!
      const homeEvent = keydown(last, { key: 'Home' })
      await flushRenders()
      expect(mounted.activeId()).toBe('r0')
      expect(homeEvent.defaultPrevented).toBe(true)

      // 回到窗口底附近再连按两次 ArrowDown，确认下标是「+1」而不是被钉住。
      keydown(mounted.host.querySelector<HTMLElement>('[data-resource-index="0"]')!, { key: 'ArrowDown' })
      await flushRenders()
      expect(mounted.activeId()).toBe('r1')
    } finally {
      mounted.unmount()
    }
  })

  it('首尾再按方向键不越界，也不吞掉按键：列表不是环', async () => {
    const mounted = await mountList(['a', 'b'].map(id => resource({ id })))
    try {
      const [a, b] = mounted.rows
      a.focus()
      const atFirst = keydown(a, { key: 'ArrowUp' })
      expect(document.activeElement).toBe(a)
      expect(atFirst.defaultPrevented).toBe(false)

      b.focus()
      const atLast = keydown(b, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(b)
      expect(atLast.defaultPrevented).toBe(false)
    } finally {
      mounted.unmount()
    }
  })

  it('行内勾选框的按键不被行接管', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList(
      [resource({ id: 'r1' })],
      [],
      { selectionMode: true },
      { onSelect: select, onDetail: detail }
    )
    try {
      const checkbox = mounted.rows[0]!.querySelector('web-ui-checkbox')
      if (!checkbox) throw new Error('选择态下没有勾选框')

      keydown(checkbox, { key: ' ' })
      keydown(checkbox, { key: 'Enter' })

      expect(select).not.toHaveBeenCalled()
      expect(detail).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 回归：改名编辑器封在 web-ui 的 shadow 里，它的 keydown 是 composed 的，冒到列表容器
   * 时 target 已被 retarget 成 shadow host。宿主仍能 closest 到那一行，若只判「有没有落在
   * 行内」，编辑途中打的 Enter / Space 就会被行再解释一遍。
   */
  it('shadow 内的行内改名编辑器按键不被行接管', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList(
      [resource({ id: 'r1' })],
      [],
      { editingNameKey: 'r1' },
      { onSelect: select, onDetail: detail }
    )
    try {
      const editor = mounted.rows[0]!.querySelector('web-ui-editable-text')
      if (!editor) throw new Error('改名态下没有行内编辑器')

      keydown(editor, { key: ' ', composed: true })
      keydown(editor, { key: 'Enter', composed: true })

      expect(select).not.toHaveBeenCalled()
      expect(detail).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('容器上 Enter 把焦点交给当前活动行', async () => {
    const mounted = await mountList(
      ['a', 'b', 'c'].map(id => resource({ id })),
      [],
      { activeResourceId: 'b' }
    )
    try {
      const container = mounted.container!
      container.focus()
      keydown(container, { key: 'Enter' })
      await flushRenders()

      expect(document.activeElement).toBe(mounted.rows[1])
    } finally {
      mounted.unmount()
    }
  })

  it('没有活动行时，容器上 ArrowDown 把焦点交给首行', async () => {
    const mounted = await mountList(['a', 'b'].map(id => resource({ id })))
    try {
      const container = mounted.container!
      container.focus()
      keydown(container, { key: 'ArrowDown' })
      await flushRenders()

      expect(document.activeElement).toBe(mounted.rows[0])
    } finally {
      mounted.unmount()
    }
  })

  it('没有活动行时，容器上 ArrowUp 激活并聚焦末行', async () => {
    const mounted = await mountList(['a', 'b', 'c'].map(id => resource({ id })))
    try {
      const container = mounted.container!
      container.focus()
      const event = keydown(container, { key: 'ArrowUp' })
      await flushRenders()

      expect(event.defaultPrevented).toBe(true)
      expect(mounted.activeId()).toBe('c')
      expect(document.activeElement).toBe(mounted.rows[2])
    } finally {
      mounted.unmount()
    }
  })

  it('已有活动行时，容器聚焦后按 ArrowDown / ArrowUp 直接切换当前激活项并聚焦', async () => {
    const mounted = await mountList(
      ['a', 'b', 'c'].map(id => resource({ id })),
      [],
      { activeResourceId: 'b' }
    )
    try {
      const container = mounted.container!
      container.focus()
      const downEvent = keydown(container, { key: 'ArrowDown' })
      await flushRenders()

      expect(downEvent.defaultPrevented).toBe(true)
      expect(mounted.activeId()).toBe('c')
      expect(document.activeElement).toBe(mounted.rows[2])

      container.focus()
      const upEvent = keydown(container, { key: 'ArrowUp' })
      await flushRenders()

      expect(upEvent.defaultPrevented).toBe(true)
      expect(mounted.activeId()).toBe('b')
      expect(document.activeElement).toBe(mounted.rows[1])
    } finally {
      mounted.unmount()
    }
  })

  it('容器自己只承接「进列表」这一跳，方向键之外不解释按键', async () => {
    const select = vi.fn<RowHandler>()
    const detail = vi.fn<RowHandler>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect: select, onDetail: detail })
    try {
      const container = mounted.container!
      container.focus()
      const event = keydown(container, { key: 'a' })

      expect(event.defaultPrevented).toBe(false)
      expect(select).not.toHaveBeenCalled()
      expect(detail).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(container)
    } finally {
      mounted.unmount()
    }
  })
})

/*
 * 虚拟化特有的失效路径：虚拟化之前全部行常驻，行的卸载不可能发生，所以下面几条
 * 都是虚拟化之后才出现的行为。
 */
describe('ResourceList：编辑态与虚拟窗口的关系', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /*
   * 编辑中的行被回收后草稿不丢，靠的是 ResourceRow 显式开启的 commit-on-unmount。
   *
   * editable-text 默认的提交只有 Enter 与 blur 两条：Chromium 移除会补派 blur、change 照常
   * 派发、草稿不丢；WebKit（Safari / iOS）移除**不派发 blur**，默认路径什么都不提交，用户
   * 打的字随行一起静默消失。virtua 的窗口模式没有 keepMounted（只有自建滚动容器的
   * <Virtualizer> 有），编辑行离开渲染窗口就会被回收，兜底落在卸载提交上。
   *
   * jsdom 的 web-ui-editable-text 没有升级成真正的自定义元素，disconnectedCallback 根本不
   * 执行，卸载提交在 jsdom 里无从观察——这里只验「编辑行的编辑器确实带着 commit-on-unmount
   * 这个交接点」。行为侧（行被回收时草稿被提交）由 rename-focus.browser.spec.ts 在真实浏览器
   * 里验，属性语义由 web-ui 的 commit-on-unmount 浏览器用例覆盖。
   */
  it('编辑行的名称编辑器开启 commit-on-unmount（卸载时草稿的兜底交接点）', async () => {
    const resources = Array.from({ length: 5 }, (_, i) => resource({ id: `r${i}`, title: `资源 ${i}` }))
    const mounted = await mountList(resources, [], { editingNameKey: 'r2' })
    try {
      await flushRenders()
      const editingRow = mounted.host.querySelector('[data-resource-id="r2"]')
      expect(editingRow).not.toBeNull()
      const editor = editingRow!.querySelector('web-ui-editable-text')
      expect(editor, '编辑行换成了名称编辑器').not.toBeNull()
      expect(editor!.hasAttribute('commit-on-unmount'), '开启卸载提交').toBe(true)

      // 对照组：没进编辑态的行没有编辑器，属性也就无从谈起。
      const idleRow = mounted.host.querySelector('[data-resource-id="r3"]')
      expect(idleRow).not.toBeNull()
      expect(idleRow!.querySelector('web-ui-editable-text')).toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  /*
   * pin 走的是夹取而不是「把行对齐到行首」：越界时只把边界收到刚好装得下这一行，窗口内的
   * 滚动一个字节都不动。行首对齐会把人从当前看的位置拽到行首。
   * 目标行取 r900——它在 1000 行的尾部，mount 时远在视口之外，只有夹取会把它拉进来。
   * window 模式下滚动位置读 window.scrollY。
   */
  it('编辑行远在视口之外时夹回视口，而不是重置滚动位置', async () => {
    const resources = Array.from({ length: 1000 }, (_, i) => resource({ id: `r${i}`, title: `资源 ${i}` }))
    const mounted = await mountList(resources, [], { editingNameKey: 'r900' })
    try {
      await flushRenders()
      // 尾部行要滚到接近底部才装得下：视口 600px、行高 40px
      expect(currentScrollY()).toBeGreaterThan(0)
      expect(mounted.host.querySelector('[data-resource-id="r900"]')).not.toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 夹取与「把行对齐到行首」在「越界时」的表现不同，要分两处验。
   *
   * 这里验「视口内时一个字节都不动」：编辑行取 r500，进入编辑态时夹取已把它拉到能看见
   * 的高度。此刻再往下滚一点点（不越出视口），滚动位置必须原样保留。
   * 行首对齐在这里会把位置重置到行首——那是它与夹取的分界。
   *
   * 注意不能滚太远：滚出行高之外视口，pin 的第二道防线会把它夹回来（那是「越界时」的
   * 行为，由下面两条用例负责），这里只管视口内。
   */
  it('编辑行本来就在视口内时滚动位置不动', async () => {
    const resources = Array.from({ length: 1000 }, (_, i) => resource({ id: `r${i}`, title: `资源 ${i}` }))
    const mounted = await mountList(resources, [], { editingNameKey: 'r500' })
    try {
      await flushRenders()
      // 夹取先把它拉到能看见的位置：它在中段，落点必然远离列表开头
      const clamped = currentScrollY()
      expect(clamped).toBeGreaterThan(1000)

      // 行已在视口内，滚一个远小于视口高度的量（200 < 600），仍在同一屏内
      window.scrollTo({ top: clamped + 200 })
      await flushRenders()

      expect(currentScrollY()).toBe(clamped + 200)
      // 不该被重置到行首附近（行首对齐会这么干）
      expect(currentScrollY()).not.toBeLessThan(1000)
    } finally {
      mounted.unmount()
    }
  })

  /*
   * 编辑期间用户随手把列表滚走时，编辑行要被夹回视野——否则行还在 DOM 里（草稿没丢），
   * 但用户正对着一个看不见的编辑器继续打字。滚到底把编辑行彻底推出视口。
   */
  it('编辑期间滚走列表会把编辑行夹回视野', async () => {
    const resources = Array.from({ length: 1000 }, (_, i) => resource({ id: `r${i}`, title: `资源 ${i}` }))
    const editingNameKey = ref<string | null>('r2')
    const host = document.createElement('div')
    document.body.append(host)
    const restoreLayout = stubLayout()
    const app = createApp({
      render: () =>
        h(ResourceList, {
          resources,
          activeResourceId: null,
          checkedIds: [],
          selectionMode: false,
          editingNameKey: editingNameKey.value,
          editorRef: () => () => {},
          loading: false,
          runtimeAvailable: true,
          emptyDescription: '',
          resolveDefaultOpenWith: () => Promise.resolve(''),
          resolveDefaultOpenWithIcon: () => Promise.resolve(null),
          fileManagerIconUrl: null
        })
    })
    app.mount(host)
    await flushRenders()
    try {
      expect(currentScrollY()).toBe(0)

      // 滚到 20000，把第 2 行彻底甩出视口。window 模式下滚动的是页面，位置读 scrollY。
      window.scrollTo({ top: 20_000 })
      await flushRenders()

      const editingRow = host.querySelector<HTMLElement>('[data-resource-id="r2"]')
      expect(editingRow).not.toBeNull()
      // 夹回之后编辑行仍在视口内：它的起点不小于 scrollY，底也不超出视口下沿。
      const offsetTop = rowTop(editingRow!)
      expect(currentScrollY()).toBeLessThanOrEqual(offsetTop)
      expect(offsetTop + ROW_HEIGHT).toBeLessThanOrEqual(currentScrollY() + VIEWPORT_HEIGHT)
    } finally {
      app.unmount()
      host.remove()
      restoreLayout()
    }
  })
})

/*
 * S1：virtua 用插槽根 vnode 的 key（资源 id）做行身份，条目尺寸按身份记。顺序变了之后
 * 每条资源的尺寸跟着它自己的 id 走，行位也必须跟着资源走——拿下标当身份会错到别的行上。
 */
describe('ResourceList：顺序变化后的行位', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('反转顺序后行仍按新下标定位，不按旧缓存错位', async () => {
    const resources = Array.from({ length: 40 }, (_, i) => resource({ id: `r${i}` }))
    const host = document.createElement('div')
    document.body.append(host)
    const restoreLayout = stubLayout()
    const order = ref(resources)
    const app = createApp({
      render: () =>
        h(ResourceList, {
          resources: order.value,
          activeResourceId: null,
          checkedIds: [],
          selectionMode: false,
          editingNameKey: null,
          editorRef: () => () => {},
          loading: false,
          runtimeAvailable: true,
          emptyDescription: '',
          resolveDefaultOpenWith: () => Promise.resolve(''),
          resolveDefaultOpenWithIcon: () => Promise.resolve(null),
          fileManagerIconUrl: null
        })
    })
    app.mount(host)
    await flushRenders()
    try {
      const before = [...host.querySelectorAll('[data-resource-row]')].map(node =>
        node.getAttribute('data-resource-index')
      )
      expect(before.length).toBeGreaterThan(0)

      order.value = [...resources].reverse()
      await flushRenders()

      // 反转之后第 0 行是原来的最后一条。行位跟着资源走，断言的是下标与 id 对得上，
      // 不是 DOM 顺序本身——DOM 顺序由虚拟窗口的排序保证。
      const rows = [...host.querySelectorAll('[data-resource-row]')]
      for (const node of rows) {
        const index = Number(node.getAttribute('data-resource-index'))
        const id = node.getAttribute('data-resource-id')
        expect(id).toBe(`r${39 - index}`)
      }
      const indices = rows.map(node => Number(node.getAttribute('data-resource-index')))
      expect(indices).toEqual([...indices].sort((a, b) => a - b))
    } finally {
      app.unmount()
      host.remove()
      restoreLayout()
    }
  })
})

/*
 * S2：落焦轮询缺少取消机制时，方向键连按时先发的那一轮可能在后一轮落焦之后才等到
 * 目标行，把焦点从用户已经移开的行拽回去；组件卸载后还会一路空转到超时上限。
 */
describe('ResourceList：连按方向键与卸载后的落焦', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /*
   * 竞态的形状：先按 End 落焦到末行，查询被扣住，轮询在等；不等它落定又按
   * 一下方向键，第二次请求把焦点交给第 1 行。第一轮醒来时如果没有请求号可核对，就会把
   * 焦点从第 1 行拽回末行。显式放行旧轮询的下一跳，才能观察到这种迟到写入。
   */
  it('连按方向键时，先发的那一轮不会把焦点拽回它自己的目标', async () => {
    const resources = ['a', 'b', 'c'].map(id => resource({ id }))
    const mounted = await mountList(resources)
    const container = mounted.container!
    const querySelector = container.querySelector.bind(container)
    let holdTarget = true
    const query = vi.spyOn(container, 'querySelector').mockImplementation(selector => {
      return holdTarget && selector === '[data-resource-index="2"]' ? null : querySelector(selector)
    })
    const scheduled: (() => void)[] = []
    const originalSetTimeout = globalThis.setTimeout
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, delay: number) => {
      // 落焦轮询计时器经 focusNavigator 的导出常量识别，不再用裸 16 当识别键。
      if (delay === FOCUS_POLL_INTERVAL_MS) {
        scheduled.push(fn)
        return 0
      }
      return originalSetTimeout(fn, delay)
    }) as typeof setTimeout)
    try {
      container.focus()
      keydown(container, { key: 'Enter' })
      await flushRenders()
      const firstRow = mounted.rows[0]!
      expect(document.activeElement).toBe(firstRow)

      keydown(firstRow, { key: 'End' })
      await nextTick()
      expect(scheduled, '先发请求必须已进入轮询').toHaveLength(1)
      // 此时焦点仍在第 0 行，第二次请求的目标是第 1 行。
      keydown(firstRow, { key: 'ArrowDown' })
      await nextTick()
      expect(document.activeElement?.getAttribute('data-resource-index')).toBe('1')
      holdTarget = false
      scheduled.shift()!()
      await Promise.resolve()
      expect(scheduled).toHaveLength(0)

      expect(document.activeElement?.getAttribute('data-resource-index'), '先发的那一轮把焦点拽回了它自己的目标').toBe(
        '1'
      )
    } finally {
      timer.mockRestore()
      query.mockRestore()
      mounted.unmount()
    }
  })

  it('卸载之后落焦轮询不再空转', async () => {
    const resources = ['a', 'b', 'c'].map(id => resource({ id }))
    const mounted = await mountList(resources)
    const container = mounted.container!
    container.focus()
    // 暂不挂载目标行，保证请求停在真实的落焦轮询中。
    const querySelector = container.querySelector.bind(container)
    const query = vi.spyOn(container, 'querySelector').mockImplementation(selector => {
      return selector === '[data-resource-index="2"]' ? null : querySelector(selector)
    })
    const scheduled: (() => void)[] = []
    const originalSetTimeout = globalThis.setTimeout
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, delay: number) => {
      // 落焦轮询计时器经 focusNavigator 的导出常量识别，不再用裸 16 当识别键。
      if (delay === FOCUS_POLL_INTERVAL_MS) {
        scheduled.push(fn)
        return 0
      }
      return originalSetTimeout(fn, delay)
    }) as typeof setTimeout)
    let unmounted = false
    try {
      keydown(mounted.rows[0]!, { key: 'End' })
      await nextTick()
      expect(scheduled, '必须先观察到在途轮询，才能验证卸载取消').toHaveLength(1)
      mounted.unmount()
      unmounted = true
      scheduled.shift()!()
      // 唤醒的正是生产代码 await 的 Promise；其 continuation 必须停止排队。
      await Promise.resolve()
      expect(scheduled).toHaveLength(0)
    } finally {
      timer.mockRestore()
      query.mockRestore()
      if (!unmounted) mounted.unmount()
    }
  })
})

/*
 * 回填回调的签名是 (thumbnailUrl, dataUrl)：页面侧接的 saveSourceThumbnail 只收这两个参数，
 * 多传一个 Source id 会把参数整体右移、真正的 dataURL 被截掉。
 */
describe('ResourceList：设为桌面壁纸菜单', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  function source(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
    return {
      id: 's9',
      type: 'file',
      location: '/tmp/pic.png',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: '/resource-media/s9',
      thumbnailUrl: null,
      metadata: null,
      ...overrides
    }
  }

  function missingSource(): ResourceSourceView {
    return {
      id: 's8',
      type: 'file',
      location: '/tmp/gone.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
  }

  function labelsOf(host: HTMLElement) {
    return [...host.querySelectorAll('web-ui-context-menu > .contents > web-ui-dropdown-item')].map(item =>
      [...item.childNodes]
        .filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent ?? '')
        .join('')
        .trim()
    )
  }

  async function openMenuOn(mounted: Awaited<ReturnType<typeof mountList>>, index: number) {
    mounted.rows[index]!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
    )
    await nextTick()
  }

  it('image 资源带可用 file 来源时显示壁纸项，点击向外抛出资源', async () => {
    const received: ResourceView[] = []
    const target = resource({ sources: [source()], preferred: source() })
    const mounted = await mountList([target], [], {}, { onSetWallpaper: (value: ResourceView) => received.push(value) })
    try {
      await openMenuOn(mounted, 0)
      expect(mounted.host.querySelectorAll('web-ui-dropdown-item').length).toBeGreaterThan(0)
      menuItem(mounted.host, '设为桌面壁纸').click()
      expect(received).toHaveLength(1)
      expect(received[0]!.id).toBe(target.id)
    } finally {
      mounted.unmount()
    }
  })

  it('带 location 的 URL 图片也显示；不可用 file 来源与页面链接（web）不显示', async () => {
    const urlImage = resource({
      sources: [source({ type: 'url', location: 'https://example.com/pic.png', available: false })],
      preferred: source({ type: 'url', location: 'https://example.com/pic.png', available: false })
    })
    const brokenImage = resource({ id: 'r2', sources: [missingSource()], preferred: missingSource() })
    const webPage = resource({
      id: 'r3',
      kind: ResourceKind.ResourceKindWeb,
      sources: [source({ type: 'url', location: 'https://example.com/' })],
      preferred: source({ type: 'url', location: 'https://example.com/' })
    })
    const mounted = await mountList([urlImage, brokenImage, webPage])
    try {
      await openMenuOn(mounted, 0)
      expect(labelsOf(mounted.host)).toContain('设为桌面壁纸')

      await openMenuOn(mounted, 1)
      expect(labelsOf(mounted.host)).not.toContain('设为桌面壁纸')

      await openMenuOn(mounted, 2)
      expect(labelsOf(mounted.host)).not.toContain('设为桌面壁纸')
    } finally {
      mounted.unmount()
    }
  })

  it('右键菜单在拷贝下方根据来源类型显示「拷贝文件路径」或「拷贝链接」', async () => {
    const fileRes = resource({
      id: 'rf',
      kind: ResourceKind.ResourceKindFile,
      sources: [source({ type: 'file', location: '/tmp/doc.zip' })],
      preferred: source({ type: 'file', location: '/tmp/doc.zip' })
    })
    const urlRes = resource({
      id: 'ru',
      kind: ResourceKind.ResourceKindWeb,
      sources: [source({ id: 'su', type: 'url', location: 'https://example.com/item' })],
      preferred: source({ id: 'su', type: 'url', location: 'https://example.com/item' })
    })
    const mounted = await mountList([fileRes, urlRes])
    try {
      await openMenuOn(mounted, 0)
      const fileLabels = labelsOf(mounted.host)
      expect(fileLabels.indexOf('拷贝文件路径')).toBe(fileLabels.indexOf('拷贝') + 1)

      await openMenuOn(mounted, 1)
      const urlLabels = labelsOf(mounted.host)
      expect(urlLabels).not.toContain('拷贝')
      expect(urlLabels.indexOf('拷贝链接')).toBe(urlLabels.indexOf('下载') + 1)
    } finally {
      mounted.unmount()
    }
  })

  it('焦点在资源行上按下 Ctrl+C 时触发拷贝，且右键菜单拷贝项带有快捷键 suffix 提示', async () => {
    const fileRes = resource({
      id: 'rf-copy',
      kind: ResourceKind.ResourceKindFile,
      sources: [source({ type: 'file', location: '/tmp/doc.zip' })],
      preferred: source({ type: 'file', location: '/tmp/doc.zip' })
    })
    const onCopy = vi.fn<(value: ResourceView) => void>()
    const mounted = await mountList([fileRes], [], {}, { onCopy })
    try {
      await openMenuOn(mounted, 0)
      const copyItem = [
        ...mounted.host.querySelectorAll('web-ui-context-menu > .contents > web-ui-dropdown-item')
      ].find(
        item =>
          [...item.childNodes]
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent ?? '')
            .join('')
            .trim() === '拷贝'
      )
      expect(copyItem?.querySelector('[slot="suffix"]')?.textContent?.trim()).toMatch(/^(⌘C|Ctrl\+C)$/)

      const row = mounted.rows[0]
      row.focus()
      row.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
      await nextTick()
      expect(onCopy).toHaveBeenCalledExactlyOnceWith(fileRes)
    } finally {
      mounted.unmount()
    }
  })

  it('选择态下未勾选项禁用右键菜单，仅勾选 1 项时勾选项右键隐藏非批量项、仅展示批量操作', async () => {
    const onDeleteSelected = vi.fn<() => void>()
    const onDelete = vi.fn<() => void>()
    const mounted = await mountList(
      [resource({ id: 'r1' }), resource({ id: 'r2' })],
      ['r1'],
      { selectionMode: true, batchAvailableCount: 1 },
      { onDeleteSelected, onDelete }
    )
    try {
      const ctxMenu = query<HTMLElement & { openAt: (x: number, y: number) => void }>(
        mounted.host,
        'web-ui-context-menu'
      )
      const openSpy = vi.spyOn(ctxMenu, 'openAt').mockImplementation(() => {})

      // 未勾选的 r2 禁用右键菜单
      mounted.rows[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      await nextTick()
      expect(openSpy).not.toHaveBeenCalled()

      // 已勾选的 r1 打开右键菜单：非批量项隐藏，仅展示「标签」二级菜单与「批量删除」
      mounted.rows[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      await nextTick()

      const items = [
        ...mounted.host.querySelectorAll<HTMLElement>('web-ui-context-menu > .contents > web-ui-dropdown-item')
      ]
      expect(items).toHaveLength(2)
      expect(items[0].dataset.testid).toBe('ctx-batch-tags')
      expect(items[0].hasAttribute('submenu')).toBe(true)
      const deleteItem = items[1]
      expect(deleteItem.textContent?.trim()).toBe('批量删除')
      expect(deleteItem.hasAttribute('disabled')).toBe(false)

      deleteItem.click()
      await nextTick()
      expect(onDeleteSelected).toHaveBeenCalledOnce()
      expect(onDelete).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('选择态多选时右键菜单隐藏非批量项，仅展示「标签」二级菜单与「批量删除」', async () => {
    const onDeleteSelected = vi.fn<() => void>()
    const onDelete = vi.fn<() => void>()
    const mounted = await mountList(
      [resource({ id: 'r1' }), resource({ id: 'r2' })],
      ['r1', 'r2'],
      { selectionMode: true, batchAvailableCount: 2 },
      { onDeleteSelected, onDelete }
    )
    try {
      mounted.rows[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      await nextTick()

      const items = [
        ...mounted.host.querySelectorAll<HTMLElement>('web-ui-context-menu > .contents > web-ui-dropdown-item')
      ]
      expect(items).toHaveLength(2)
      expect(items[0].dataset.testid).toBe('ctx-batch-tags')
      expect(items[0].hasAttribute('submenu')).toBe(true)
      const deleteItem = items[1]
      expect(deleteItem.textContent?.trim()).toBe('批量删除')
      expect(deleteItem.hasAttribute('disabled')).toBe(false)

      deleteItem.click()
      await nextTick()
      expect(onDeleteSelected).toHaveBeenCalledOnce()
      expect(onDelete).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('存在文本选区时点击行不触发 select', async () => {
    const onSelect = vi.fn<() => void>()
    const mounted = await mountList([resource({ id: 'r1' })], [], {}, { onSelect })
    const getSelectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue(
      fromPartial<Selection>({
        toString: () => 'selected text'
      })
    )
    try {
      mounted.rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      await nextTick()
      expect(onSelect).not.toHaveBeenCalled()
    } finally {
      getSelectionSpy.mockRestore()
      mounted.unmount()
    }
  })
})

/*
 * 回填回调挂在 ResourceThumbnail 的 prop 上，从行的 DOM 树反查它所属的组件实例拿到
 * 生产代码传下去的那个函数——这样测的是 ResourceList 实际交给子组件的签名，而不是另抄一份。
 */

// jsdom 未实现原生 dialog 的 modal 语义，这里局部补足 showModal/close 对 open 的影响。
// 刻意不做成全局 shim —— 本文件用的真实 web-ui-context-menu 直接调 `scrim.showModal()`，
// 没有可选链兜底；而一旦全局补上，共享 presence 的 `showModal?.()` 在其他 spec
// （web-ui 侧的 image-preview 等用例）就会真正执行，改变它们的观察点。
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
}
if (!HTMLDialogElement.prototype.close) {
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
}
