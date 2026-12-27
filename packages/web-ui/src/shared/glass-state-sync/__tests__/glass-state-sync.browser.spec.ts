import { html, LitElement } from 'lit'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineGlassStateSync, type GlassStateSyncOptions } from '@/shared/glass-state-sync'
import { flush, waitForUpdate } from '@/shared/test-utils'

class GlassStateTestHost extends LitElement {
  override render() {
    return html`<slot></slot>`
  }
}

if (!customElements.get('glass-state-test-host')) {
  customElements.define('glass-state-test-host', GlassStateTestHost)
}

function findGlassTarget(event: PointerEvent): HTMLElement | null {
  return (
    event
      .composedPath()
      .find((node): node is HTMLElement => node instanceof HTMLElement && node.hasAttribute('data-glass-target')) ??
    null
  )
}

function createHarness(overrides: Partial<GlassStateSyncOptions<HTMLElement>> = {}) {
  const host = document.createElement('glass-state-test-host') as GlassStateTestHost
  const api = defineGlassStateSync<HTMLElement>({
    findTarget: findGlassTarget,
    isEligible: target => !target.hasAttribute('disabled'),
    ...overrides
  }).make({ host })

  const addTarget = (disabled = false): HTMLDivElement => {
    const target = document.createElement('div')
    target.setAttribute('data-glass-target', '')
    if (disabled) target.setAttribute('disabled', '')
    host.append(target)
    return target
  }

  const connect = async (): Promise<void> => {
    document.body.append(host)
    await waitForUpdate(host)
  }

  return { host, api, addTarget, connect }
}

function dispatchPointer(target: EventTarget, type: string, init: PointerEventInit = {}): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      ...init
    })
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('defineGlassStateSync（浏览器）', () => {
  it('只在合格目标上同步 hover/active，空白区不触发', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    const disabled = addTarget(true)
    await connect()

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    dispatchPointer(disabled, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    dispatchPointer(host, 'pointerover')
    dispatchPointer(host, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('保留暂不合格的悬停目标，资格恢复后经 sync 重算', async () => {
    const { host, api, addTarget, connect } = createHarness()
    const target = addTarget(true)
    await connect()

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    target.removeAttribute('disabled')
    api.sync()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
  })

  it('属性布尔值不变时不重复写 DOM', async () => {
    const { host, api, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)

    const writes: MutationRecord[] = []
    const observer = new MutationObserver(records => writes.push(...records))
    observer.observe(host, { attributes: true, attributeFilter: ['data-wui-glass-hover', 'data-wui-glass-active'] })

    dispatchPointer(target, 'pointerover')
    api.sync()
    api.sync()
    await flush()
    observer.disconnect()

    expect(writes).toHaveLength(0)
  })

  it('多指按压与同指针移出目标互不干扰', async () => {
    const { host, addTarget, connect } = createHarness()
    const first = addTarget()
    const second = addTarget()
    await connect()

    dispatchPointer(first, 'pointerdown', { pointerId: 1 })
    dispatchPointer(second, 'pointerdown', { pointerId: 2 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)

    dispatchPointer(first, 'pointerup', { pointerId: 1 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    dispatchPointer(second, 'pointerover', { pointerId: 2 })
    dispatchPointer(first, 'pointerover', { pointerId: 2 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    dispatchPointer(second, 'pointerdown', { pointerId: 2 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)
    dispatchPointer(second, 'pointerup', { pointerId: 2 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('非主键 pointerup 不清除左键按压的 active', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerdown', { pointerId: 1, button: 0 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    dispatchPointer(target, 'pointerup', { pointerId: 1, button: 2 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    dispatchPointer(target, 'pointerup', { pointerId: 1, button: 0 })
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('按压中失去资格会撤销 active，恢复资格且未抬指时不复活', async () => {
    const { host, api, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    target.setAttribute('disabled', '')
    api.sync()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    target.removeAttribute('disabled')
    api.sync()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)
  })

  it('窗口失焦仅撤销 active，聚焦按真实 :hover 校准悬停目标', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    let hovering = true
    const matches = vi.spyOn(target, 'matches')
    matches.mockImplementation(selector =>
      selector === ':hover' ? hovering : Element.prototype.matches.call(target, selector)
    )

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    window.dispatchEvent(new Event('blur'))
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    window.dispatchEvent(new Event('focus'))
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)

    hovering = false
    window.dispatchEvent(new Event('focus'))
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    matches.mockImplementation(selector => {
      if (selector === ':hover') throw new Error('unsupported selector')
      return Element.prototype.matches.call(target, selector)
    })
    window.dispatchEvent(new Event('focus'))
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
  })

  it('invalidateRemoved 清理同任务移除重插的悬停与按压条目', async () => {
    const { host, api, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    target.remove()
    host.append(target)
    api.invalidateRemoved([target])
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('invalidateRemoved 按祖先包含关系清理被移除子树内的目标', async () => {
    const { host, api, addTarget, connect } = createHarness()
    const wrapper = document.createElement('div')
    const target = addTarget()
    wrapper.append(target)
    host.append(wrapper)
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    wrapper.remove()
    host.append(wrapper)
    api.invalidateRemoved([wrapper])
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('pointercancel 清理全部指针状态', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    dispatchPointer(target, 'pointercancel')

    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('pointerleave 在宿主上清理全部指针状态', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    dispatchPointer(host, 'pointerleave', { bubbles: false })

    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('pointerout 离开窗口时清理全部指针状态', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    dispatchPointer(target, 'pointerout', { relatedTarget: host })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    dispatchPointer(target, 'pointerout', { relatedTarget: null })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('pointerup 对触控清理 hover，对鼠标按坐标重解析释放目标', async () => {
    const first = document.createElement('div')
    first.setAttribute('data-glass-target', '')
    const second = document.createElement('div')
    second.setAttribute('data-glass-target', '')
    const { host, addTarget, connect } = createHarness({
      resolveTargetAtPoint: clientX => (clientX >= 100 ? second : clientX < 50 ? first : null)
    })
    addTarget()
    host.append(first, second)
    await connect()

    dispatchPointer(first, 'pointerover', { pointerType: 'touch' })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    dispatchPointer(first, 'pointerup', { pointerType: 'touch', clientX: 10 })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    dispatchPointer(first, 'pointerover')
    dispatchPointer(first, 'pointerup', { clientX: 120 })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)

    second.setAttribute('disabled', '')
    dispatchPointer(first, 'pointerup', { clientX: 120 })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    dispatchPointer(first, 'pointerover')
    dispatchPointer(first, 'pointerup', { clientX: 75 })
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
  })

  it('忽略 Shadow DOM 内的目标，契约仅覆盖 Light DOM 子项', async () => {
    const { host, addTarget, connect } = createHarness()
    const light = addTarget()
    await connect()
    const shadowTarget = document.createElement('div')
    shadowTarget.setAttribute('data-glass-target', '')
    host.shadowRoot?.append(shadowTarget)

    dispatchPointer(shadowTarget, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    dispatchPointer(light, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
  })

  it('宿主断开清理属性与监听，重连后恢复同步', async () => {
    const { host, addTarget, connect } = createHarness()
    const target = addTarget()
    const observerObserve = vi.spyOn(MutationObserver.prototype, 'observe')
    const hostAdd = vi.spyOn(host, 'addEventListener')
    const hostRemove = vi.spyOn(host, 'removeEventListener')
    const windowAdd = vi.spyOn(window, 'addEventListener')
    const windowRemove = vi.spyOn(window, 'removeEventListener')
    await connect()
    const pointerAdds = hostAdd.mock.calls.filter(([type]) => String(type).startsWith('pointer'))
    const windowAdds = windowAdd.mock.calls.filter(([type]) => type === 'blur' || type === 'focus')
    expect(pointerAdds).toHaveLength(6)
    expect(windowAdds).toHaveLength(2)
    expect(observerObserve).not.toHaveBeenCalled()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    host.remove()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
    for (const [type, listener] of pointerAdds) {
      expect(
        hostRemove.mock.calls.some(
          ([removedType, removedListener]) => removedType === type && removedListener === listener
        )
      ).toBe(true)
    }
    for (const [type, listener] of windowAdds) {
      expect(
        windowRemove.mock.calls.some(
          ([removedType, removedListener]) => removedType === type && removedListener === listener
        )
      ).toBe(true)
    }

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    document.body.append(host)
    await waitForUpdate(host)
    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
  })

  it('observeAttributes 模式下属性变化自动重算，并消费 removedNodes', async () => {
    const { host, addTarget, connect } = createHarness({ observeAttributes: ['disabled'] })
    const target = addTarget()
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    await connect()
    expect(observe).toHaveBeenCalledTimes(1)

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)

    target.setAttribute('disabled', '')
    await flush()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)

    target.removeAttribute('disabled')
    await flush()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)

    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)
    target.remove()
    host.append(target)
    await flush()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    host.remove()
    expect(disconnect).toHaveBeenCalledTimes(1)

    document.body.append(host)
    await waitForUpdate(host)
    expect(observe).toHaveBeenCalledTimes(2)
    host.remove()
    expect(disconnect).toHaveBeenCalledTimes(2)
  })

  it('observeAttributes 为空数组时仍监听 childList 失效', async () => {
    const { host, addTarget, connect } = createHarness({ observeAttributes: [] })
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(true)

    target.remove()
    host.append(target)
    await flush()
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('emitActive 关闭时不写 active 属性并清理陈旧 active', async () => {
    const { host, api, addTarget, connect } = createHarness({ emitActive: false })
    const target = addTarget()
    await connect()

    dispatchPointer(target, 'pointerover')
    expect(host.hasAttribute('data-wui-glass-hover')).toBe(true)
    dispatchPointer(target, 'pointerdown')
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)

    host.setAttribute('data-wui-glass-active', '')
    api.sync()
    expect(host.hasAttribute('data-wui-glass-active')).toBe(false)
  })
})
