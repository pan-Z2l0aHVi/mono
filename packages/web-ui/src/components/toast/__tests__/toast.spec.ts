import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { query, queryA11y } from '@/shared/test-utils'

import type { WebUiToast, ToastPosition, ToastType } from '..'
import { toast } from '..'

function createToastElement(attrs?: Record<string, string>, message = 'test message'): WebUiToast {
  const el = document.createElement('web-ui-toast')
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v)
    }
  }
  el.message = message
  document.body.appendChild(el)
  return el
}

function touchPointerEvent(type: string): PointerEvent {
  const event = new PointerEvent(type, { bubbles: true })
  Object.defineProperty(event, 'pointerType', { value: 'touch' })
  return event
}

function getFallbackOverlayRoot(): ShadowRoot | null {
  return document.querySelector<HTMLElement>('[data-wui-overlay-root]')?.shadowRoot ?? null
}

function getToasts(): NodeListOf<WebUiToast> {
  return (
    getFallbackOverlayRoot()?.querySelectorAll<WebUiToast>('web-ui-toast') ??
    document.querySelectorAll<WebUiToast>('web-ui-toast')
  )
}

// 定位器（非断言）：容器以 data 属性标识 position，不用 class 名单。
function getToastContainer(position: ToastPosition): HTMLElement | null {
  return getFallbackOverlayRoot()?.querySelector<HTMLElement>(`[data-wui-toast-position="${position}"]`) ?? null
}

// 公开观察面：overlay root 里实际挂载的 web-ui-toast 元素（取代内部测试钩子 toast._visibleCount()）。
function mountedToasts(): WebUiToast[] {
  return Array.from(getToasts())
}

/** panel 里第一个带非空可访问名的控件。按「有名字」定位，不钉名字的字面量。 */
function namedControl(el: WebUiToast): Element | null {
  return (
    [...(el.shadowRoot?.querySelectorAll<HTMLElement>('[aria-label]') ?? [])].find(
      control => control.getAttribute('aria-label')?.trim() !== ''
    ) ?? null
  )
}

/**
 * jsdom 下的退场兜底窗口：toast 的 fallback 计时器是
 * `getTransitionDuration(panel) + 80`（shared/overlay/presence.ts 的 `EXIT_FALLBACK_BUFFER`），
 * panel 过渡时长在 jsdom 读不到样式表，落到 `DEFAULT_EXIT_DURATION = 160`，合计 240ms。
 * 真浏览器里 `transitionend` 先到、兜底只是保险；本常量只服务 jsdom 口径，命名以替代
 * 散落的裸 240。
 */
const EXIT_FALLBACK_WINDOW_MS = 240

// 等待 toast 完成挂载和动画（批量挂载微任务 + el.show() 的 rAF）
async function waitForToastMounted(): Promise<void> {
  // flushBatch 是 Promise.resolve().then 排的微任务；show() 在 mountToast 的 rAF 里
  await Promise.resolve()
  vi.advanceTimersToNextFrame()
  await Promise.resolve()
}

beforeEach(() => {
  document.body.innerHTML = ''
  toast._reset()
  // 全量 fake 定时器（含 requestAnimationFrame）；duration 与 dismiss fallback 由 advance 精确推进
  vi.useFakeTimers()
})

afterEach(() => {
  toast._reset()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('WebUiToast 组件', () => {
  describe('属性：type', () => {
    const types: ToastType[] = ['success', 'info', 'warning', 'error']

    for (const t of types) {
      it(`${t} 类型属性反射`, async () => {
        const el = createToastElement({ type: t })
        await el.updateComplete
        expect(el.type).toBe(t)
        expect(el.getAttribute('type')).toBe(t)
        el.remove()
      })
    }
  })

  describe('属性：visible', () => {
    // 默认 false 已在「自动关闭 / show()」各条里被行为覆盖（未 show 时不播报也不计时）。
    it('visible 反射到 host', async () => {
      const el = createToastElement()
      el.visible = true
      await el.updateComplete
      expect(el.hasAttribute('visible')).toBe(true)

      el.visible = false
      await el.updateComplete
      expect(el.hasAttribute('visible')).toBe(false)
      el.remove()
    })
  })

  describe('属性：noCloseButton', () => {
    /*
     * 关闭 button 是「指针可达」的公开控件，按「有可访问名」定位而不是内部 class。
     * 刻意不钉名字的字面量：可访问名必须存在是 AT 契约，叫什么属于本地化内容。
     * 两条合成一条：要么渲染出可命名的关闭 button，要么完全不渲染。
     */
    it('默认渲染可访问的关闭 button，no-close-button 时不渲染', async () => {
      const closable = createToastElement()
      await closable.updateComplete
      expect(closable.noCloseButton).toBe(false)
      expect(namedControl(closable)).not.toBeNull()
      closable.remove()

      const bare = createToastElement({ 'no-close-button': '' })
      await bare.updateComplete
      expect(bare.hasAttribute('no-close-button')).toBe(true)
      expect(namedControl(bare)).toBeNull()
      bare.remove()
    })
  })

  describe('无障碍：播报语义', () => {
    it('非 error 类型为礼貌播报，error 提升为 alert（assertive）', async () => {
      const info = createToastElement({ type: 'info' })
      await info.updateComplete
      const infoPanel = queryA11y(info, '[aria-live]')
      expect(infoPanel?.getAttribute('aria-live')).toBe('polite')
      expect(infoPanel?.getAttribute('aria-atomic')).toBe('true')
      // 非 error 不设 role：交给容器的 role="log" 以 polite 播报
      expect(infoPanel?.hasAttribute('role')).toBe(false)
      info.remove()

      const error = createToastElement({ type: 'error' })
      await error.updateComplete
      const errorPanel = queryA11y(error, '[aria-live]')
      expect(errorPanel?.getAttribute('aria-live')).toBe('assertive')
      expect(errorPanel?.getAttribute('role')).toBe('alert')
      error.remove()
    })
  })

  describe('属性：position', () => {
    // 默认值已在「容器管理：position 容器承担礼貌播报语义」与 upsert 用例里被
    // 行为后果覆盖（不传 position 时 toast 落进 top-right 容器）。这里只钉反射。
    it('position 反射到 host', async () => {
      const el = createToastElement({ position: 'bottom-left' })
      await el.updateComplete
      expect(el.getAttribute('position')).toBe('bottom-left')
      el.remove()
    })
  })

  describe('属性：show-timestamp 与关闭按钮尺寸', () => {
    it('默认隐藏时间戳，设置 show-timestamp 后展示并反射到 host', async () => {
      const el = createToastElement({ heading: '已保存' })
      await el.updateComplete
      expect(el.showTimestamp).toBe(false)
      expect(el.hasAttribute('show-timestamp')).toBe(false)
      expect(el.shadowRoot?.querySelector('.toast-time')).toBeNull()

      el.showTimestamp = true
      await el.updateComplete
      expect(el.hasAttribute('show-timestamp')).toBe(true)
      expect(el.shadowRoot?.querySelector('.toast-time')?.textContent?.trim()).toBeTruthy()
      el.remove()
    })

    it('关闭按钮使用 20px 尺寸', async () => {
      const el = createToastElement({ heading: '可关闭' })
      await el.updateComplete
      const closeBtn = el.shadowRoot?.querySelector('.toast-close-btn')
      expect(closeBtn?.getAttribute('size')).toBe('20')
      el.remove()
    })

    it('toast() 支持初始 showTimestamp、同 tick 合并与挂载后切换，且创建时间保持稳定', async () => {
      const preFlushId = toast.info('排队中', { duration: 0 })
      toast.info('排队更新', { id: preFlushId, showTimestamp: true })
      await waitForToastMounted()

      const el = mountedToasts()[0]!
      expect(el.showTimestamp).toBe(true)
      const initialTime = el.shadowRoot?.querySelector('.toast-time')?.textContent?.trim()
      expect(initialTime).toBeTruthy()

      await vi.advanceTimersByTimeAsync(120_000)
      toast.info('省略 showTimestamp 保持展示', { id: preFlushId })
      await el.updateComplete
      expect(el.showTimestamp).toBe(true)
      expect(el.shadowRoot?.querySelector('.toast-time')?.textContent?.trim()).toBe(initialTime)

      toast.info('隐藏时间戳', { id: preFlushId, showTimestamp: false })
      await el.updateComplete
      expect(el.showTimestamp).toBe(false)
      expect(el.shadowRoot?.querySelector('.toast-time')).toBeNull()

      toast.info('初始即带时间戳', { duration: 0, showTimestamp: true })
      await waitForToastMounted()
      const second = mountedToasts()[1]!
      expect(second.showTimestamp).toBe(true)
      expect(second.shadowRoot?.querySelector('.toast-time')).not.toBeNull()
    })
  })

  describe('方法：show()', () => {
    it('show() 设置 visible 为 true', async () => {
      const el = createToastElement()
      await el.updateComplete
      el.show()
      await el.updateComplete
      expect(el.visible).toBe(true)
      el.remove()
    })
  })

  describe('方法：dismiss()', () => {
    it('dismiss() 设置 visible 为 false', async () => {
      const el = createToastElement()
      await el.updateComplete
      el.show()
      await el.updateComplete
      el.dismiss()
      await el.updateComplete
      expect(el.visible).toBe(false)
      el.remove()
    })

    it.each(['transition-first', 'fallback-only'])('dismiss() 单次触发 toast-close：%s', async signal => {
      const el = createToastElement()
      el.duration = 0
      await el.updateComplete
      el.show()
      await el.updateComplete

      const handler = vi.fn<(e: Event) => void>()
      el.addEventListener('toast-close', handler)

      el.dismiss('manual')
      await el.updateComplete
      const panel = query<Element>(el.shadowRoot, '[aria-live]')
      panel.firstElementChild!.dispatchEvent(new Event('transitionend', { bubbles: true }))
      expect(handler).not.toHaveBeenCalled()
      if (signal === 'transition-first') {
        panel.dispatchEvent(new Event('transitionend', { bubbles: true }))
      }
      expect(handler).toHaveBeenCalledTimes(signal === 'transition-first' ? 1 : 0)
      if (signal === 'transition-first') panel.dispatchEvent(new Event('transitionend', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      expect(handler).toHaveBeenCalledTimes(1)
      const detail = (handler.mock.calls[0][0] as CustomEvent).detail
      expect(detail.reason).toBe('manual')
      expect(vi.getTimerCount()).toBe(0)
      el.remove()
    })

    it.each([false, true])('退场期间卸载会释放完成监听与 fallback：已提交=%s', async committed => {
      const el = createToastElement()
      el.duration = 0
      await el.updateComplete
      el.show()
      await el.updateComplete
      const handler = vi.fn<(event: Event) => void>()
      el.addEventListener('toast-close', handler)
      el.dismiss()
      if (committed) await el.updateComplete
      expect(vi.getTimerCount()).toBe(committed ? 1 : 0)
      el.remove()
      await el.updateComplete
      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(handler).not.toHaveBeenCalled()
    })

    it('show() 取消前一次退场，新一轮仍可独立关闭', async () => {
      const el = createToastElement()
      el.duration = 0
      await el.updateComplete
      el.show()
      await el.updateComplete
      const handler = vi.fn<(event: Event) => void>()
      el.addEventListener('toast-close', handler)
      el.dismiss()
      el.show()
      await el.updateComplete
      query<Element>(el.shadowRoot, '[aria-live]').dispatchEvent(new Event('transitionend', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(handler).not.toHaveBeenCalled()
      expect(el.visible).toBe(true)
      el.dismiss('manual')
      await el.updateComplete
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(handler).toHaveBeenCalledOnce()
      expect((handler.mock.calls[0][0] as CustomEvent).detail.reason).toBe('manual')
      el.remove()
    })
  })

  describe('指针暂停', () => {
    it('pointerenter 暂停自动关闭', async () => {
      const el = createToastElement()
      el.duration = 500
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      // enter 清掉 duration timer，推进远超 duration 也不应关闭
      await vi.advanceTimersByTimeAsync(600)

      expect(el.visible).toBe(true)
      el.dismiss()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      el.remove()
    })

    it('show 前已悬停时不启动自动关闭计时', async () => {
      const el = createToastElement()
      el.duration = 500
      await el.updateComplete
      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      el.show()
      await el.updateComplete
      await vi.advanceTimersByTimeAsync(600)
      expect(el.visible).toBe(true)
      expect(el.hoverPaused).toBe(true)
      el.remove()
    })

    it('pointerleave 续跑剩余时间，而不是重启满时长', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      await vi.advanceTimersByTimeAsync(900)
      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
      // 续跑剩余 100ms：若是「离开重启满时长」，这里要 1000 + 240 才够
      await vi.advanceTimersByTimeAsync(100 + 240)

      expect(el.visible).toBe(false)
      el.remove()
    })

    it('漏掉 pointerleave 时由 document pointerover 兜底恢复', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      // 悬停多久都不关，也没有任何兜底上限
      await vi.advanceTimersByTimeAsync(5000)
      expect(el.visible).toBe(true)

      // 指针落到别的元素上：pointerover 冒泡到 document，路径不含 toast
      document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000 + 240)

      expect(el.visible).toBe(false)
      el.remove()
    })

    it('指针移出窗口时由 relatedTarget 为空的 pointerout 兜底恢复', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(5000)
      expect(el.visible).toBe(true)

      // 元素间移动的 pointerout 带 relatedTarget，只有离开窗口/目标消失才是 null
      document.body.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000 + 240)

      expect(el.visible).toBe(false)
      el.remove()
    })

    it('指针移出文档时由 document pointerleave 兜底恢复', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(5000)
      expect(el.visible).toBe(true)

      document.dispatchEvent(new PointerEvent('pointerleave'))
      await vi.advanceTimersByTimeAsync(1000 + 240)

      expect(el.visible).toBe(false)
      el.remove()
    })

    it('悬停暂停期间搬迁节点不吞掉剩余时间', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      // 降级路径的 pause/resume 成对出现：悬停未结束时 resume 不点火
      el.pauseAutoClose()
      el.resumeAutoClose()
      await vi.advanceTimersByTimeAsync(1000 + 240)
      expect(el.visible).toBe(true)

      el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000 + 240)

      expect(el.visible).toBe(false)
      el.remove()
    })

    it('悬停期间把 duration 改成 0：恢复后不自动关闭', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      el.setDuration(0)
      el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(5000)

      expect(el.visible).toBe(true)
      expect(el.dismissing).toBe(false)
      el.dismiss()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      el.remove()
    })

    it('悬停期间 upsert 显式 duration 不点火', async () => {
      const id = toast.info('第一条', { id: 'hover-duration', duration: 1000 })
      await waitForToastMounted()
      const el = mountedToasts()[0]
      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(3000)
      expect(el.visible).toBe(true)

      toast.info('第二条', { id, duration: 1000 })
      await el.updateComplete
      await vi.advanceTimersByTimeAsync(3000)
      expect(el.visible).toBe(true)

      el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000 + 240)

      expect(el.visible).toBe(false)
    })

    it('touch pointerenter 不暂停自动关闭', async () => {
      const el = createToastElement()
      el.duration = 200
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.dispatchEvent(touchPointerEvent('pointerenter'))
      // touch 指针不清 timer，duration(200) 后自动关闭 + fallback(240)
      await vi.advanceTimersByTimeAsync(440)

      expect(el.visible).toBe(false)
      el.remove()
    })
  })

  describe('自动关闭', () => {
    it('到达 duration 后自动关闭', async () => {
      const el = createToastElement()
      el.duration = 200
      await el.updateComplete
      el.show()
      await el.updateComplete

      // duration(200) 触发 dismiss + fallback(240) 完成退场
      await vi.advanceTimersByTimeAsync(440)

      expect(el.visible).toBe(false)
      el.remove()
    })

    it('duration 为 0 时不自动关闭', async () => {
      const el = createToastElement()
      el.duration = 0
      await el.updateComplete
      el.show()
      await el.updateComplete

      await vi.advanceTimersByTimeAsync(200)

      expect(el.visible).toBe(true)
      el.dismiss()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      el.remove()
    })
  })

  describe('自动关闭：暂停与续跑', () => {
    /*
     * 「没有计时器」与「已到期」必须分开表达：搬迁节点走 pause/resume 降级时会先清掉
     * duration 回调，若两者共用同一个 0，正好在「deadline 已过、回调还没执行」的窗口里
     * 搬迁，这条 toast 就再也不会自动关闭。
     */
    it('暂停时已到期：续跑立即退场，而不是永不关闭', async () => {
      const el = createToastElement()
      el.duration = 1000
      await el.updateComplete
      el.show()
      await el.updateComplete

      // 只拨时钟、不推进定时器队列：造出「到期但回调还没跑」的窗口
      // （advanceTimersByTime 会顺手把回调跑掉，复现不出这个窗口）。
      vi.setSystemTime(Date.now() + 2000)

      el.pauseAutoClose()
      el.resumeAutoClose()

      expect(el.dismissing).toBe(true)
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(el.visible).toBe(false)
      el.remove()
    })

    it('暂停时本就没有计时器（duration 为 0）：续跑不启动倒计时', async () => {
      const el = createToastElement()
      el.duration = 0
      await el.updateComplete
      el.show()
      await el.updateComplete

      el.pauseAutoClose()
      el.resumeAutoClose()
      await vi.advanceTimersByTimeAsync(5000)

      expect(el.visible).toBe(true)
      expect(el.dismissing).toBe(false)
      el.remove()
    })
  })
})

describe('toast 命令式 API', () => {
  describe('命令式快捷入口', () => {
    /*
     * 四个 shortcut 共用同一套挂载管线，差异只有「传哪个 type」。表驱动合成一条：
     * 逐个开元素重复断言 toHaveLength(1) 会让这条低价值契约有四份可被整体删掉的副本。
     * 各自的默认时长另有专条覆盖（error 是 5000）。
     */
    const shortcuts = [
      ['success', toast.success],
      ['info', toast.info],
      ['warning', toast.warning],
      ['error', toast.error]
    ] as const

    it('四个 shortcut 都挂载出对应类型的 toast，并各自返回唯一 id', async () => {
      for (const [type, shortcut] of shortcuts) {
        const id = shortcut('消息')
        expect(id).toBeTruthy()
        await waitForToastMounted()

        const mounted = mountedToasts()
        expect(mounted.map(el => el.type)).toContain(type)
        expect(mounted.map(el => el.toastId)).toContain(id)
        expect(mounted.find(el => el.toastId === id)?.heading).toBe('消息')

        toast.clear()
        await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      }

      // 两次调用不撞 id：撞了会让两条 toast 互相覆盖。
      const first = toast.success('消息1')
      const second = toast.success('消息2')
      await waitForToastMounted()
      expect(first).not.toBe(second)
      expect(mountedToasts()).toHaveLength(2)
    })

    it('裸字符串等价于 heading，不写入 message', async () => {
      toast('裸字符串')
      await waitForToastMounted()

      const [el] = mountedToasts()
      expect(el.heading).toBe('裸字符串')
      expect(el.message).toBe('')
    })

    it('快捷入口首参写进 heading，options.message 作为正文', async () => {
      toast.warning('标题', { message: '正文' })
      await waitForToastMounted()

      const [el] = mountedToasts()
      expect(el.heading).toBe('标题')
      expect(el.message).toBe('正文')
    })
  })

  describe('命令式 API：upsert 语义（同 id 复用同一条 toast）', () => {
    it('同 tick 内重复 id 只挂载一条，内容以后一次为准', async () => {
      const first = toast({ message: '1', id: 'dup' })
      const second = toast({ message: '2', id: 'dup' })
      await waitForToastMounted()

      expect(second).toBe(first)
      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].message).toBe('2')
    })

    it('已挂载后重复 id 更新 message，不传 type 时保留原类型', async () => {
      const id = toast.info('上传中 0%', { id: 'upload', duration: 0 })
      await waitForToastMounted()

      toast({ id, message: '上传中 60%' })
      await waitForToastMounted()

      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].message).toBe('上传中 60%')
      expect(mountedToasts()[0].type).toBe('info')
    })

    it('已挂载后重复 id 可切换 type 与正文', async () => {
      const id = toast.info('上传中 0%', { id: 'upload', duration: 0 })
      await waitForToastMounted()

      toast.success('完成', { id, message: '上传完成' })
      await waitForToastMounted()

      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].type).toBe('success')
      expect(mountedToasts()[0].heading).toBe('完成')
      expect(mountedToasts()[0].message).toBe('上传完成')
    })

    it('省略 duration 时不重启倒计时，自关闭时点不变', async () => {
      const id = toast.info('倒计时', { id: 'timer', duration: 1000 })
      await waitForToastMounted()

      await vi.advanceTimersByTimeAsync(600)
      toast({ id, message: '倒计时' })
      // 剩余约 400ms 后自关闭 + 退场；若 patch 重启了计时，此时仍应可见。
      await vi.advanceTimersByTimeAsync(400 + 240)

      expect(mountedToasts()).toHaveLength(0)
    })

    it('显式传 duration 时重新开始计时', async () => {
      const id = toast.info('倒计时', { id: 'timer', duration: 1000 })
      await waitForToastMounted()

      await vi.advanceTimersByTimeAsync(600)
      toast({ id, message: '重新计时', duration: 1000 })
      // 旧计时在 1000ms 处就该关掉它；重启后此时仍在。
      await vi.advanceTimersByTimeAsync(400 + 240)
      expect(mountedToasts()).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(600 + 240)
      expect(mountedToasts()).toHaveLength(0)
    })

    /*
     * `toast.error` 的 5000 默认值只在挂载时兜底，不进 options：否则 upsert 每次都判定为
     * 「显式传入 duration」而重启倒计时，与 README 写明的「只有显式传入才重启」直接矛盾。
     */
    it('toast.error 未显式传 duration 时不重启倒计时', async () => {
      const id = toast.info('倒计时', { id: 'timer', duration: 1000 })
      await waitForToastMounted()

      await vi.advanceTimersByTimeAsync(600)
      toast.error('重试失败', { id })
      // 原计时点在 1000ms 处；若 shortcut 注入了隐式 duration，此刻这条应当仍在。
      await vi.advanceTimersByTimeAsync(400 + 240)

      expect(mountedToasts()).toHaveLength(0)
    })

    it('error 的默认 duration 是 5000，通用形式同样兜底', async () => {
      const shortcut = toast.error('连接中断')
      const generic = toast({ message: '通用形式', type: 'error' })
      await waitForToastMounted()

      // 只看仍在计时的元素：默认值若仍是 3000，此刻两条都已进入退场（仍在 DOM，但 dismissing）
      await vi.advanceTimersByTimeAsync(3000)
      expect(
        mountedToasts()
          .filter(el => !el.dismissing)
          .map(el => el.toastId)
      ).toEqual([shortcut, generic])

      await vi.advanceTimersByTimeAsync(2000 + 240)
      expect(mountedToasts()).toHaveLength(0)
    })

    it('position 变化时搬进新容器、清理空容器并保住剩余计时', async () => {
      const id = toast.info('搬家中', { id: 'move', position: 'top-right', duration: 1000 })
      await waitForToastMounted()

      await vi.advanceTimersByTimeAsync(400)
      toast({ id, message: '搬家中', position: 'bottom-left' })

      const el = mountedToasts()[0]
      expect(el.position).toBe('bottom-left')
      expect(getToastContainer('bottom-left')?.contains(el)).toBe(true)
      expect(getToastContainer('top-right')).toBeNull()

      // 搬运不应清掉自动关闭计时：剩余约 600ms 后自关闭 + 退场。
      await vi.advanceTimersByTimeAsync(600 + 240)
      expect(mountedToasts()).toHaveLength(0)
    })

    it('计时已到期但回调尚未执行时搬迁 position，仍会退场而不是永久滞留', async () => {
      const id = toast.info('滞留', { id: 'stuck', position: 'top-right', duration: 1000 })
      await waitForToastMounted()

      // 只拨时钟、不推进定时器队列：造出「deadline 已过、duration 回调还排在队列里没跑」的窗口。
      vi.setSystemTime(Date.now() + 2000)

      toast({ id, message: '滞留', position: 'bottom-left' })

      // 剩余时间按「已到期」处理：立刻退场；若被当成「本来就没有计时器」，它会一直挂在页面上。
      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].dismissing).toBe(true)

      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(mountedToasts()).toHaveLength(0)
    })

    it('关闭后重传同 id 新建一条', async () => {
      const id = toast.info('第一轮', { id: 'cycle', duration: 0 })
      await waitForToastMounted()

      toast.close(id)
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(mountedToasts()).toHaveLength(0)

      const again = toast.info('第二轮', { id: 'cycle', duration: 0 })
      await waitForToastMounted()

      expect(again).toBe(id)
      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].heading).toBe('第二轮')
    })

    it('close() 能收走不在管理器内的同 id 残留元素', async () => {
      toast.info('占位', { duration: 0 })
      await waitForToastMounted()

      const container = getToastContainer('top-right')!
      const stray = document.createElement('web-ui-toast')
      stray.toastId = 'stray'
      container.appendChild(stray)

      toast.close('stray')

      const remaining = Array.from(getToasts()).map(el => el.toastId)
      expect(remaining).not.toContain('stray')
    })

    /*
     * 退场窗口：`close()` 只把 visible 置 false，元素要等退场结束、toast-close 派发后才解除映射。
     * 这段窗口内元素仍连接、仍被映射持有，但**不再接受更新**——若复用同一条，补丁会写进一条
     * 正在消失的元素，退场结束后通知彻底丢失，而返回值仍是同一个 id，调用方无从区分。
     */
    it('退场窗口内重传同 id 立刻新建一条可见 toast', async () => {
      const id = toast.info('第一轮', { id: 'cycle', duration: 0 })
      await waitForToastMounted()

      toast.close(id)
      expect(mountedToasts()[0].dismissing).toBe(true)

      const again = toast({ id, message: '第二轮' })
      await waitForToastMounted()

      expect(again).toBe(id)
      const visible = mountedToasts().filter(el => !el.dismissing)
      expect(visible).toHaveLength(1)
      expect(visible[0].message).toBe('第二轮')
    })

    it('退场中的旧元素收尾时不会删掉同 id 的新元素', async () => {
      const id = toast.info('第一轮', { id: 'cycle', duration: 0 })
      await waitForToastMounted()

      toast.close(id)
      toast({ id, message: '第二轮' })
      await waitForToastMounted()

      // 推进到旧元素的退场兜底定时器之后：它的 toast-close 按元素身份解绑，不应波及新元素
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].message).toBe('第二轮')
      expect(mountedToasts()[0].dismissing).toBe(false)
    })

    it('元素被宿主摘出 DOM 后重传同 id 新建一条', async () => {
      const id = toast.info('第一轮', { id: 'cycle', duration: 0 })
      await waitForToastMounted()

      // 宿主（框架卸载、容器被替换等）直接移出节点：disconnectedCallback 只清计时器
      mountedToasts()[0].remove()

      toast({ id, message: '第二轮' })
      await waitForToastMounted()

      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].message).toBe('第二轮')
    })
  })

  describe('命令式 API：toast.close()', () => {
    it('按 id 关闭 toast', async () => {
      const id = toast.info('待关闭')
      await waitForToastMounted()
      expect(mountedToasts()).toHaveLength(1)

      toast.close(id)
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      expect(mountedToasts()).toHaveLength(0)
    })

    it('关闭不存在的 id 无副作用', () => {
      toast.close('nonexistent')
      expect(mountedToasts()).toHaveLength(0)
    })

    /*
     * 「还没开始显示」有两种状态，都能被 close() 取消；否则调用方以为关掉了，元素照常出现。
     */
    it('close() 能取消同 tick 仍在待挂载队列里的条目', async () => {
      const id = toast.info('还没出现', { id: 'queued' })
      toast.close(id)
      await waitForToastMounted()

      expect(mountedToasts()).toHaveLength(0)
      expect(getToastContainer('top-right')).toBeNull()
    })

    it('close() 能收走已挂载但 show() 还没跑的 toast，且只派发一次 toast-close', async () => {
      const id = toast.info('还没显示', { id: 'pre-show' })
      // 只冲微任务：flushBatch 已挂载，rAF 里的 show() 还没跑
      await Promise.resolve()
      expect(mountedToasts()).toHaveLength(1)
      expect(mountedToasts()[0].visible).toBe(false)

      const handler = vi.fn<(e: Event) => void>()
      document.addEventListener('toast-close', handler)

      toast.close(id)
      await waitForToastMounted()

      expect(mountedToasts()).toHaveLength(0)
      expect(handler).toHaveBeenCalledTimes(1)
      expect((handler.mock.calls[0][0] as CustomEvent).detail).toEqual({ id, reason: 'programmatic' })

      document.removeEventListener('toast-close', handler)
    })
  })

  describe('命令式 API：toast.clear()', () => {
    it('清除所有 toast', async () => {
      toast.info('1')
      toast.info('2')
      toast.info('3')
      await waitForToastMounted()
      expect(mountedToasts()).toHaveLength(3)

      toast.clear()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      expect(mountedToasts()).toHaveLength(0)
    })

    it('clear() 能取消同 tick 仍在待挂载队列里的条目', async () => {
      toast.info('队列一', { id: 'q1' })
      toast.info('队列二', { id: 'q2' })
      toast.clear()
      await waitForToastMounted()

      expect(mountedToasts()).toHaveLength(0)
    })
  })

  describe('toast-close 事件', () => {
    it('手动关闭 reason 为 manual', async () => {
      const id = toast({ message: 'manual', closable: true, duration: 0 })
      await waitForToastMounted()

      const all = getToasts()
      expect(all.length).toBeGreaterThan(0)
      const el = all[0]

      const handler = vi.fn<(e: Event) => void>()
      document.addEventListener('toast-close', handler)

      el.dismiss('manual')
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      const closeEvent = handler.mock.calls.find(c => (c[0] as CustomEvent).detail.id === id)
      expect(closeEvent).toBeTruthy()
      expect((closeEvent![0] as CustomEvent).detail.reason).toBe('manual')

      document.removeEventListener('toast-close', handler)
    })

    it('程序化关闭 reason 为 programmatic', async () => {
      const id = toast.info('prog')
      await waitForToastMounted()

      const handler = vi.fn<(e: Event) => void>()
      document.addEventListener('toast-close', handler)

      toast.close(id)
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      const closeEvent = handler.mock.calls.find(c => (c[0] as CustomEvent).detail.id === id)
      expect(closeEvent).toBeTruthy()
      expect((closeEvent![0] as CustomEvent).detail.reason).toBe('programmatic')

      document.removeEventListener('toast-close', handler)
    })

    it('clear 关闭 reason 为 clear', async () => {
      const id = toast.info('clear-test')
      await waitForToastMounted()

      const handler = vi.fn<(e: Event) => void>()
      document.addEventListener('toast-close', handler)

      toast.clear()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      expect(handler.mock.calls.length).toBeGreaterThan(0)
      const closeEvent = handler.mock.calls[0][0] as CustomEvent<{ id: string; reason: string }>
      expect(closeEvent.detail).toEqual({ id, reason: 'clear' })

      document.removeEventListener('toast-close', handler)
    })
  })

  describe('容器管理', () => {
    it('不同 position 创建不同容器', async () => {
      toast.success('右上', { position: 'top-right' })
      toast.success('左下', { position: 'bottom-left' })
      await waitForToastMounted()

      expect(getToastContainer('top-right')).toBeTruthy()
      expect(getToastContainer('bottom-left')).toBeTruthy()
    })

    it('同一 position 复用容器', async () => {
      toast.success('1', { position: 'top-left' })
      toast.success('2', { position: 'top-left' })
      await waitForToastMounted()

      expect(getFallbackOverlayRoot()?.querySelectorAll('[data-wui-toast-position="top-left"]').length).toBe(1)
    })

    it('position 容器承担礼貌播报语义', async () => {
      toast.info('test')
      await waitForToastMounted()
      const container = getToastContainer('top-right')
      expect(container).toBeTruthy()
      // 容器对 AT 的公开语义：礼貌播报的日志区，新增条目被播报。
      expect(container?.getAttribute('role')).toBe('log')
      expect(container?.getAttribute('aria-live')).toBe('polite')
      expect(container?.getAttribute('aria-relevant')).toBe('additions')
    })

    it('options.container 传入普通元素时，容器内联 scrollbar 主题兜底', async () => {
      const host = document.createElement('div')
      document.body.append(host)

      toast.info('test', { container: host })
      await waitForToastMounted()

      const container = host.querySelector<HTMLElement>('.wui-toast-container')
      expect(container).toBeTruthy()
      // 消费者容器没有受管 overlay root 的样式注入，.wui-scroll 类无处匹配；
      // 内联声明与 scrollbar.css 同源，滚动条仍读主题 token。
      expect(container?.style.scrollbarColor).toBe('var(--wui-scrollbar-handle, rgb(0 0 0 / 0.39)) transparent')
      expect(container?.style.scrollbarWidth).toBe('var(--wui-scrollbar-width, auto)')
    })
  })

  describe('连续调用', () => {
    it('大量连续调用不报错', async () => {
      for (let i = 0; i < 10; i++) {
        toast.info(`消息 ${i}`)
      }
      await waitForToastMounted()
      expect(mountedToasts()).toHaveLength(10)

      toast.clear()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(mountedToasts()).toHaveLength(0)
    })
  })

  describe('action 操作按钮与焦点暂停', () => {
    it('传入 action 时在右侧渲染 secondary web-ui-button 并添加 has-action 类', async () => {
      const onClick = vi.fn<() => void>()
      toast.success('下载完成', {
        duration: 6000,
        action: { label: '查看', onClick }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete
      const panel = el.shadowRoot?.querySelector('.toast')
      const btn = el.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')

      expect(panel?.classList.contains('has-action')).toBe(true)
      expect(panel?.classList.contains('no-close')).toBe(false)
      expect(btn?.tagName.toLowerCase()).toBe('web-ui-button')
      expect(btn?.getAttribute('variant')).toBe('secondary')
      expect(btn?.textContent?.trim()).toBe('查看')
    })

    it('action.label 为空或纯空白时不渲染按钮', async () => {
      toast.success('下载完成', {
        action: { label: '   ', onClick: vi.fn<() => void>() }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.toast-action-btn')).toBeNull()
      expect(el.shadowRoot?.querySelector('.toast')?.classList.contains('has-action')).toBe(false)
    })

    it('点击 action 按钮触发 onClick 并默认以 manual 关闭 toast，退场中不重复触发', async () => {
      const onClick = vi.fn<() => void>()
      const id = toast.success('下载完成', {
        duration: 6000,
        action: { label: '查看', onClick }
      })
      await waitForToastMounted()

      const handler = vi.fn<(e: Event) => void>()
      document.addEventListener('toast-close', handler)

      const el = mountedToasts()[0]
      await el.updateComplete
      const btn = el.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')
      expect(btn).toBeTruthy()

      btn!.click()
      // 退场期间再次点击应被忽略
      btn!.click()
      expect(onClick).toHaveBeenCalledTimes(1)
      expect(el.dismissing).toBe(true)

      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      const closeEvent = handler.mock.calls.find(c => (c[0] as CustomEvent).detail.id === id)
      expect((closeEvent?.[0] as CustomEvent)?.detail.reason).toBe('manual')
      document.removeEventListener('toast-close', handler)
    })

    it('dismissOnClick 为 false 时点击仅触发回调不关闭 toast', async () => {
      const onClick = vi.fn<() => void>()
      toast.info('已更新', {
        duration: 6000,
        action: { label: '撤销', onClick, dismissOnClick: false }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete
      const btn = el.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')
      btn!.click()

      expect(onClick).toHaveBeenCalledTimes(1)
      expect(el.dismissing).toBe(false)
      expect(el.visible).toBe(true)
    })

    it('onClick 同步抛错或异步 reject 均捕获并照常关闭 toast', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      toast.success('同步失败测试', {
        duration: 6000,
        action: {
          label: '查看',
          onClick: () => {
            throw new Error('boom')
          }
        }
      })
      await waitForToastMounted()
      const el1 = mountedToasts()[0]
      await el1.updateComplete
      el1.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')?.click()
      expect(el1.dismissing).toBe(true)

      toast.clear()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)

      toast.success('异步失败测试', {
        duration: 6000,
        action: {
          label: '查看',
          onClick: async () => {
            throw new Error('async boom')
          }
        }
      })
      await waitForToastMounted()
      const el2 = mountedToasts()[0]
      await el2.updateComplete
      el2.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')?.click()
      await Promise.resolve()
      expect(el2.dismissing).toBe(true)
      expect(errorSpy).toHaveBeenCalled()

      errorSpy.mockRestore()
    })

    it('upsert 复用 id 时省略 action 保留原按钮，传入 null 清除按钮，同 tick 合并语义一致', async () => {
      const firstClick = vi.fn<() => void>()
      const secondClick = vi.fn<() => void>()

      // 同 tick 队列合并：保留 action
      toast.info('下载中', { id: 'dl-1', action: { label: '查看', onClick: firstClick } })
      toast.success('下载完成', { id: 'dl-1' })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.toast-action-btn')?.textContent?.trim()).toBe('查看')

      // 已挂载 upsert：显式传 undefined 仍保留
      toast.success('下载完成 2', { id: 'dl-1', action: undefined })
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.toast-action-btn')?.textContent?.trim()).toBe('查看')

      // 更新 action
      toast.success('下载完成 3', { id: 'dl-1', action: { label: '打开', onClick: secondClick } })
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.toast-action-btn')?.textContent?.trim()).toBe('打开')

      // 显式传 null 清除 action
      toast.success('下载完成 4', { id: 'dl-1', action: null })
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.toast-action-btn')).toBeNull()
    })

    it('action 与 showTimestamp 和 closable: false 共存时正确渲染类名与节点', async () => {
      toast.success('下载完成', {
        showTimestamp: true,
        closable: false,
        action: { label: '打开系统文件管理器查看', onClick: vi.fn<() => void>() }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete
      const panel = el.shadowRoot?.querySelector('.toast')
      expect(panel?.classList.contains('has-action')).toBe(true)
      expect(panel?.classList.contains('no-close')).toBe(true)
      expect(el.shadowRoot?.querySelector('.toast-time')).toBeTruthy()
      expect(el.shadowRoot?.querySelector('.toast-action-label')?.textContent?.trim()).toBe('打开系统文件管理器查看')
    })

    it('focusin 暂停自动关闭，focusout 离开后恢复剩余倒计时', async () => {
      toast.success('下载完成', {
        duration: 4000,
        action: { label: '查看', onClick: vi.fn<() => void>() }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete

      await vi.advanceTimersByTimeAsync(1000)
      el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))

      await vi.advanceTimersByTimeAsync(10000)
      expect(el.dismissing).toBe(false)
      expect(el.visible).toBe(true)

      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
      await vi.advanceTimersByTimeAsync(2500)
      expect(el.dismissing).toBe(false)

      await vi.advanceTimersByTimeAsync(600)
      expect(el.dismissing).toBe(true)
    })

    it('真实聚焦操作按钮时保持暂停；降级重连丢失焦点或 upsert 移除聚焦按钮后恢复倒计时', async () => {
      const id = toast.success('下载完成', {
        duration: 2000,
        action: { label: '查看', onClick: vi.fn<() => void>() }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete

      const actionBtn = el.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')
      const nativeBtn = actionBtn?.shadowRoot?.querySelector<HTMLButtonElement>('button')
      expect(nativeBtn).not.toBeNull()

      // 真实聚焦内部按钮：调用 resumeAutoClose() 仍因 _hasInnerFocus() 保持暂停
      nativeBtn!.focus()
      el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      el.resumeAutoClose()
      await vi.advanceTimersByTimeAsync(5000)
      expect(el.dismissing).toBe(false)

      // 同 id upsert 移除正在聚焦的 action 按钮（不派发 focusout 的场景下由 updated() 复核并恢复倒计时）
      toast.success('已更新', { id, action: null })
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.toast-action-btn')).toBeNull()

      await vi.advanceTimersByTimeAsync(2100)
      expect(el.dismissing).toBe(true)
    })

    it('降级重连丢失焦点时 resumeAutoClose 会复核并恢复倒计时，不会永久停留', async () => {
      toast.success('下载完成', {
        duration: 2000,
        action: { label: '查看', onClick: vi.fn<() => void>() }
      })
      await waitForToastMounted()

      const el = mountedToasts()[0]
      await el.updateComplete

      const actionBtn = el.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')
      const nativeBtn = actionBtn?.shadowRoot?.querySelector<HTMLButtonElement>('button')
      nativeBtn?.focus()
      el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(5000)
      expect(el.dismissing).toBe(false)

      // 摘出重插导致真实焦点丢失
      const parent = el.parentElement!
      el.pauseAutoClose()
      nativeBtn?.blur()
      parent.appendChild(el)
      el.resumeAutoClose()

      await vi.advanceTimersByTimeAsync(2100)
      expect(el.dismissing).toBe(true)
    })
  })

  describe('onClose 回调生命周期', () => {
    it('自动到期、手动关闭与点击 action 均精确触发一次 onClose 并携带正确 reason', async () => {
      const autoClose = vi.fn<(reason: string) => void>()
      toast.info('自动关闭', { duration: 1000, onClose: autoClose })
      await waitForToastMounted()
      await vi.advanceTimersByTimeAsync(1000 + EXIT_FALLBACK_WINDOW_MS)
      expect(autoClose).toHaveBeenCalledTimes(1)
      expect(autoClose).toHaveBeenCalledWith('auto')

      const manualClose = vi.fn<(reason: string) => void>()
      toast.info('手动关闭', { duration: 5000, onClose: manualClose })
      await waitForToastMounted()
      const manualEl = mountedToasts()[0]!
      await manualEl.updateComplete
      manualEl.shadowRoot?.querySelector<HTMLElement>('.toast-close-btn')?.click()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(manualClose).toHaveBeenCalledTimes(1)
      expect(manualClose).toHaveBeenCalledWith('manual')

      const actionClose = vi.fn<(reason: string) => void>()
      const onAction = vi.fn<() => void>()
      toast.info('撤销关闭', {
        duration: 5000,
        action: { label: '撤销', onClick: onAction },
        onClose: actionClose
      })
      await waitForToastMounted()
      const actionEl = mountedToasts()[0]!
      await actionEl.updateComplete
      actionEl.shadowRoot?.querySelector<HTMLElement>('.toast-action-btn')?.click()
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(onAction).toHaveBeenCalledTimes(1)
      expect(actionClose).toHaveBeenCalledTimes(1)
      expect(actionClose).toHaveBeenCalledWith('manual')
    })

    it('悬停暂停期间不触发 onClose，移开后到期触发', async () => {
      const onClose = vi.fn<(reason: string) => void>()
      toast.info('悬停测试', { duration: 1000, onClose })
      await waitForToastMounted()
      const el = mountedToasts()[0]!

      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(5000)
      expect(onClose).not.toHaveBeenCalled()

      el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000 + EXIT_FALLBACK_WINDOW_MS)
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(onClose).toHaveBeenCalledWith('auto')
    })

    it('pendingBatch 未挂载即被 close/clear 取消时仍触发对应 reason 的 onClose', async () => {
      const closeCb = vi.fn<(reason: string) => void>()
      const id = toast.info('队列取消', { id: 'q-close', onClose: closeCb })
      toast.close(id)
      expect(closeCb).toHaveBeenCalledTimes(1)
      expect(closeCb).toHaveBeenCalledWith('programmatic')

      const clearCb = vi.fn<(reason: string) => void>()
      toast.info('队列清空', { id: 'q-clear', onClose: clearCb })
      toast.clear()
      expect(clearCb).toHaveBeenCalledTimes(1)
      expect(clearCb).toHaveBeenCalledWith('clear')
      await waitForToastMounted()
      expect(mountedToasts()).toHaveLength(0)
    })

    it('退场窗口内同 id upsert 新建元素不串扰旧元素与新元素的 onClose', async () => {
      const firstClose = vi.fn<(reason: string) => void>()
      const secondClose = vi.fn<(reason: string) => void>()
      const id = toast.info('第一条', { id: 'shared-id', duration: 0, onClose: firstClose })
      await waitForToastMounted()

      toast.close(id)
      toast.info('第二条', { id, duration: 0, onClose: secondClose })
      await waitForToastMounted()

      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(firstClose).toHaveBeenCalledTimes(1)
      expect(firstClose).toHaveBeenCalledWith('programmatic')
      expect(secondClose).not.toHaveBeenCalled()

      toast.close(id)
      await vi.advanceTimersByTimeAsync(EXIT_FALLBACK_WINDOW_MS)
      expect(secondClose).toHaveBeenCalledTimes(1)
      expect(secondClose).toHaveBeenCalledWith('programmatic')
    })

    it('非 moveBefore 降级迁移不提前触发 onClose 且保留剩余计时，真断连时兜底触发一次', async () => {
      const onClose = vi.fn<(reason: string) => void>()
      const id = toast.info('迁移测试', { id: 'relocate-cb', position: 'top-right', duration: 1000, onClose })
      await waitForToastMounted()

      await vi.advanceTimersByTimeAsync(400)
      toast.info('迁移测试', { id, position: 'bottom-left' })
      await Promise.resolve()
      expect(onClose).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(600 + EXIT_FALLBACK_WINDOW_MS)
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(onClose).toHaveBeenCalledWith('auto')

      const disconnectedClose = vi.fn<(reason: string) => void>()
      toast.info('真断连', { duration: 5000, onClose: disconnectedClose })
      await waitForToastMounted()
      mountedToasts()[0]!.remove()
      await Promise.resolve()
      expect(disconnectedClose).toHaveBeenCalledTimes(1)
      expect(disconnectedClose).toHaveBeenCalledWith('programmatic')
    })

    it('toast._reset() 清理已挂载和待挂载条目时不泄漏触发 onClose', async () => {
      const mountedClose = vi.fn<(reason: string) => void>()
      const queuedClose = vi.fn<(reason: string) => void>()
      toast.info('已挂载', { duration: 5000, onClose: mountedClose })
      await waitForToastMounted()
      toast.info('待挂载', { duration: 5000, onClose: queuedClose })

      toast._reset()
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(6000)

      expect(mountedClose).not.toHaveBeenCalled()
      expect(queuedClose).not.toHaveBeenCalled()
    })
  })
})
