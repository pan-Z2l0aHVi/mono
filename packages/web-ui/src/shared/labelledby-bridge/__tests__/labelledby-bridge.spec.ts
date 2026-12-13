import { LitElement } from 'lit'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { flush, waitForUpdate } from '@/shared/test-utils'

import { defineLabelledbyBridge, LabelledbyController } from '../index'

describe('defineLabelledbyBridge', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.()
  })

  it('解析多 ID 引用文本并在引用节点文本变化与延迟插入时通知更新', async () => {
    const first = document.createElement('span')
    first.id = 'bridge-first'
    first.textContent = '总计'
    document.body.append(first)

    const host = document.createElement('div')
    document.body.append(host)

    let idRefs = 'bridge-first bridge-late'
    const onChange = vi.fn<() => void>()
    const bridge = defineLabelledbyBridge().make({
      host,
      getIdRefs: () => idRefs,
      onChange
    })
    cleanups.push(() => {
      bridge.disconnect()
      host.remove()
      first.remove()
    })

    bridge.sync()
    expect(bridge.getText()).toBe('总计')
    expect(bridge.getTargets()).toEqual([first])

    const late = document.createElement('span')
    late.id = 'bridge-late'
    late.textContent = '件数'
    document.body.append(late)
    cleanups.push(() => late.remove())

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    bridge.sync()
    expect(bridge.getText()).toBe('总计 件数')
    expect(bridge.getTargets()).toEqual([first, late])

    late.textContent = '箱数'
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2))
    bridge.sync()
    expect(bridge.getText()).toBe('总计 箱数')

    idRefs = ''
    bridge.sync()
    expect(bridge.getText()).toBe('')
    expect(bridge.getTargets()).toEqual([])
  })

  it('对直接引用的 input 优先使用关联 label，无 label 时回退到 input.value 并跟随输入变化', async () => {
    const input = document.createElement('input')
    input.id = 'bridge-input'
    input.value = '初始值'
    const host = document.createElement('div')
    document.body.append(input, host)

    const onChange = vi.fn<() => void>()
    const bridge = defineLabelledbyBridge().make({
      host,
      getIdRefs: () => input.id,
      onChange
    })
    cleanups.push(() => {
      bridge.disconnect()
      host.remove()
      input.remove()
    })

    bridge.sync()
    expect(bridge.getText()).toBe('初始值')

    input.value = '更新值'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(onChange).toHaveBeenCalledTimes(1)
    bridge.sync()
    expect(bridge.getText()).toBe('更新值')

    const label = document.createElement('label')
    label.htmlFor = input.id
    label.textContent = '自定义名称'
    document.body.append(label)
    cleanups.push(() => label.remove())

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2))
    bridge.sync()
    expect(bridge.getText()).toBe('自定义名称')
  })

  it('在运行时支持 ariaLabelledByElements 时走原生快速路径，不支持时返回 false', () => {
    const label = document.createElement('span')
    label.id = 'bridge-native-label'
    label.textContent = '原生标签'
    const host = document.createElement('div')
    const target = document.createElement('input')
    document.body.append(label, host, target)

    let idRefs: string | undefined = label.id
    const bridge = defineLabelledbyBridge().make({
      host,
      getIdRefs: () => idRefs,
      onChange: () => {}
    })
    cleanups.push(() => {
      bridge.disconnect()
      host.remove()
      label.remove()
      target.remove()
    })

    // jsdom 默认不支持 ariaLabelledByElements
    expect(bridge.supportsNativeElements()).toBe(false)
    expect(bridge.syncTarget(target)).toBe(false)

    // 模拟支持 ariaLabelledByElements 的浏览器运行时
    const assigned = new WeakMap<Element, Element[] | null>()
    Object.defineProperty(Element.prototype, 'ariaLabelledByElements', {
      configurable: true,
      get() {
        return assigned.get(this as Element) ?? null
      },
      set(value: Element[] | null) {
        assigned.set(this as Element, value)
      }
    })
    cleanups.push(() => {
      Reflect.deleteProperty(Element.prototype, 'ariaLabelledByElements')
    })

    expect(bridge.supportsNativeElements()).toBe(true)
    expect(bridge.syncTarget(target)).toBe(true)
    expect(target.ariaLabelledByElements).toEqual([label])

    idRefs = undefined
    expect(bridge.syncTarget(target)).toBe(true)
    expect(target.ariaLabelledByElements).toBeNull()
  })

  it('遵循 WAI-ARIA AccName 1.2：不递归跟随被引用节点自身或其子节点上的 aria-labelledby', () => {
    const outerSource = document.createElement('span')
    outerSource.id = 'bridge-outer-source'
    outerSource.textContent = '外部来源'

    const aliasLabel = document.createElement('span')
    aliasLabel.id = 'bridge-alias-label'
    aliasLabel.setAttribute('aria-labelledby', outerSource.id)
    aliasLabel.textContent = '自身文本'

    const nestedWrapper = document.createElement('span')
    nestedWrapper.id = 'bridge-nested-wrapper'
    const nestedChild = document.createElement('span')
    nestedChild.setAttribute('aria-labelledby', outerSource.id)
    nestedChild.textContent = '子节点文本'
    nestedWrapper.append('前缀 ', nestedChild)

    const host = document.createElement('div')
    document.body.append(outerSource, aliasLabel, nestedWrapper, host)

    const bridge = defineLabelledbyBridge().make({
      host,
      getIdRefs: () => `${aliasLabel.id} ${nestedWrapper.id}`,
      onChange: () => {}
    })
    cleanups.push(() => {
      bridge.disconnect()
      host.remove()
      outerSource.remove()
      aliasLabel.remove()
      nestedWrapper.remove()
    })

    bridge.sync()
    expect(bridge.getText()).toBe('自身文本 前缀 子节点文本')
  })

  it('disconnect 后不再响应外部节点变更', async () => {
    const label = document.createElement('span')
    label.id = 'bridge-disconnect-label'
    label.textContent = '初始'
    const host = document.createElement('div')
    document.body.append(label, host)

    const onChange = vi.fn<() => void>()
    const bridge = defineLabelledbyBridge().make({
      host,
      getIdRefs: () => label.id,
      onChange
    })
    cleanups.push(() => {
      bridge.disconnect()
      host.remove()
      label.remove()
    })

    bridge.sync()
    // 正向控制：连接态下修改引用节点文本必须触发 onChange
    label.textContent = '连接态变更'
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))

    bridge.disconnect()
    label.textContent = '断开后变更'
    await flush()
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})

class LabelledbyControllerHost extends LitElement {
  idRefs: string | undefined
  readonly target = document.createElement('input')
  readonly onChange = vi.fn<() => void>()
  readonly labelledby = new LabelledbyController(this, {
    getIdRefs: () => this.idRefs,
    getTarget: () => this.target,
    onChange: () => {
      this.onChange()
      this.requestUpdate()
    }
  })
}

if (!customElements.get('wui-test-labelledby-controller-host')) {
  customElements.define('wui-test-labelledby-controller-host', LabelledbyControllerHost)
}

describe('LabelledbyController', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.()
  })

  it('自动接管 connected/updated/disconnected 生命周期并同步原生目标引用', async () => {
    const label = document.createElement('span')
    label.id = 'controller-label'
    label.textContent = '控制器标题'

    const assigned = new WeakMap<Element, Element[] | null>()
    Object.defineProperty(Element.prototype, 'ariaLabelledByElements', {
      configurable: true,
      get() {
        return assigned.get(this as Element) ?? null
      },
      set(value: Element[] | null) {
        assigned.set(this as Element, value)
      }
    })
    cleanups.push(() => {
      Reflect.deleteProperty(Element.prototype, 'ariaLabelledByElements')
    })

    const host = document.createElement('wui-test-labelledby-controller-host') as LabelledbyControllerHost
    host.idRefs = label.id
    document.body.append(label, host)
    cleanups.push(() => {
      host.remove()
      label.remove()
    })

    await waitForUpdate(host)
    expect(host.labelledby.getText()).toBe('控制器标题')
    expect(host.target.ariaLabelledByElements).toEqual([label])

    label.textContent = '更新后的标题'
    await vi.waitFor(() => expect(host.onChange).toHaveBeenCalledTimes(1))
    await waitForUpdate(host)
    expect(host.labelledby.getText()).toBe('更新后的标题')

    host.remove()
    label.textContent = '卸载后变更'
    await flush()
    expect(host.onChange).toHaveBeenCalledTimes(1)
  })
})
