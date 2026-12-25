import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { getFallbackOverlayRoot } from '@/shared/overlay/overlay-root'
import { cleanupElement, mountElement, waitForUpdate } from '@/shared/test-utils'

import { type SpinnerVariant, WebUiSpinner } from '..'

afterEach(() => {
  // 用例体里切过假时钟；断言中途失败时不会执行到 useRealTimers，必须先复位。
  vi.useRealTimers()
  document.body.replaceChildren()
  WebUiSpinner.hide()
})

describe('WebUiSpinner 组件', () => {
  describe('无障碍契约', () => {
    // 组件只在消费者没给语义时兜底；覆盖会把调用方自己的 role / aria-label 吞掉。
    it('默认给出加载中的 status 语义', async () => {
      const el = mountElement<WebUiSpinner>('web-ui-spinner')
      await waitForUpdate(el)

      expect(el.getAttribute('role')).toBe('status')
      expect(el.getAttribute('aria-label')).toBe('Loading')
      cleanupElement(el)
    })

    it('消费者自带 role / aria-label 时不被组件覆盖', async () => {
      const el = mountElement<WebUiSpinner>('web-ui-spinner', {
        attrs: { role: 'alert', 'aria-label': '自定义加载提示' }
      })
      await waitForUpdate(el)

      expect(el.getAttribute('role')).toBe('alert')
      expect(el.getAttribute('aria-label')).toBe('自定义加载提示')
      cleanupElement(el)
    })
  })

  describe('variant 属性与规范化', () => {
    it('默认 variant 为 icon，设置为 box 时正确反射', async () => {
      const el = mountElement<WebUiSpinner>('web-ui-spinner')
      await waitForUpdate(el)

      expect(el.variant).toBe('icon')

      el.variant = 'box'
      await waitForUpdate(el)

      expect(el.variant).toBe('box')
      expect(el.getAttribute('variant')).toBe('box')
      cleanupElement(el)
    })

    it('非法 variant 值回退为 icon 并修正 attribute', async () => {
      const el = mountElement<WebUiSpinner>('web-ui-spinner', {
        attrs: { variant: 'unknown' }
      })
      await waitForUpdate(el)

      expect(el.variant).toBe('icon')
      expect(el.getAttribute('variant')).toBe('icon')

      el.variant = fromAny<SpinnerVariant, unknown>('pill')
      await waitForUpdate(el)

      expect(el.variant).toBe('icon')
      expect(el.getAttribute('variant')).toBe('icon')
      cleanupElement(el)
    })

    it('从 box 移除 variant attribute 时回退为默认 icon', async () => {
      const el = mountElement<WebUiSpinner>('web-ui-spinner', {
        attrs: { variant: 'box' }
      })
      await waitForUpdate(el)
      expect(el.variant).toBe('box')

      el.removeAttribute('variant')
      await waitForUpdate(el)

      // Lit suppresses property-to-attribute reflection during attributeChangedCallback,
      // so removing the attribute falls back to 'icon' while keeping the attribute absent.
      expect(el.variant).toBe('icon')
      expect(el.hasAttribute('variant')).toBe(false)
      cleanupElement(el)
    })
  })

  describe('命令式 API: show / hide', () => {
    it('show() 无主题时挂载到 fallback overlay root，hide() 移除它', () => {
      const el = WebUiSpinner.show()
      expect(getFallbackOverlayRoot().contains(el)).toBe(true)

      WebUiSpinner.hide()
      expect(el.isConnected).toBe(false)
    })

    it('show() 接受 size、description、color 与 variant，缺省 variant 为 icon', () => {
      const defaultEl = WebUiSpinner.show()
      expect(defaultEl.variant).toBe('icon')

      const el = WebUiSpinner.show({
        size: 40,
        description: '正在加载数据...',
        color: 'rebeccapurple',
        variant: 'box'
      })

      expect(el.size).toBe(40)
      expect(el.description).toBe('正在加载数据...')
      expect(el.color).toBe('rebeccapurple')
      expect(el.variant).toBe('box')
    })

    it('show() 传入非法 variant 时回退为 icon', () => {
      const el = WebUiSpinner.show({ variant: fromAny<SpinnerVariant, unknown>('invalid') })
      expect(el.variant).toBe('icon')
    })

    // 全屏 overlay 同时只能有一个：第二次 show 要接管，第一次必须离开文档。
    it('多次 show() 只保留最新一个', () => {
      const first = WebUiSpinner.show()
      const second = WebUiSpinner.show()

      expect(first.isConnected).toBe(false)
      expect(second.isConnected).toBe(true)

      WebUiSpinner.hide()
    })

    it('show({ duration }) 到时自动关闭', () => {
      vi.useFakeTimers()
      const el = WebUiSpinner.show({ duration: 500 })
      expect(el.isConnected).toBe(true)

      vi.advanceTimersByTime(500)
      expect(el.isConnected).toBe(false)
      vi.useRealTimers()
    })

    it('命令式实例可以手动移除', () => {
      const el = WebUiSpinner.show()

      el.remove()

      expect(el.isConnected).toBe(false)
    })

    it('同一命令式实例重新挂载时不移除自身', () => {
      const el = WebUiSpinner.show()
      el.remove()

      getFallbackOverlayRoot().append(el)

      expect(getFallbackOverlayRoot().contains(el)).toBe(true)

      WebUiSpinner.hide()
    })

    it('duration 为 0 时不自动关闭', () => {
      vi.useFakeTimers()
      const el = WebUiSpinner.show({ duration: 0 })

      vi.advanceTimersByTime(10_000)
      expect(el.isConnected).toBe(true)
      vi.useRealTimers()
    })

    it('hide() 清掉 duration 定时器，隐藏后不再自行关闭', () => {
      vi.useFakeTimers()
      const el = WebUiSpinner.show({ duration: 1000 })
      WebUiSpinner.hide()

      vi.advanceTimersByTime(10_000)
      expect(el.isConnected).toBe(false)
      vi.useRealTimers()
    })

    it('未 show 时 hide() 不报错', () => {
      expect(() => WebUiSpinner.hide()).not.toThrow()
    })
  })
})
