import '..'

import { fromAny } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import { cleanupElement, contractReflection, mountElement, query, queryA11y, waitForUpdate } from '@/shared/test-utils'

import type { WebUiProgressCircle } from '..'

const createCircle = (attrs?: Record<string, string>): WebUiProgressCircle =>
  mountElement<WebUiProgressCircle>('web-ui-progress-circle', { attrs })

describe('WebUiProgressCircle 组件', () => {
  contractReflection('property 写入后同步到宿主 attribute', () => createCircle(), [
    ['value', 42, 'value', '42'],
    ['max', 240, 'max', '240'],
    ['variant', 'pie', 'variant', 'pie'],
    ['showValue', true, 'show-value', ''],
    ['valuePlacement', 'right', 'value-placement', 'right']
  ])

  describe('数值与进度语义', () => {
    it('默认值与 progressbar ARIA 语义正确', async () => {
      const el = createCircle()
      await waitForUpdate(el)

      expect(el.value).toBe(0)
      expect(el.max).toBe(100)
      expect(el.variant).toBe('ring')
      expect(el.showValue).toBe(false)
      expect(el.valuePlacement).toBe('center')
      expect(el.getAttribute('role')).toBe('progressbar')
      expect(el.getAttribute('aria-valuemin')).toBe('0')
      expect(el.getAttribute('aria-valuemax')).toBe('100')
      expect(el.getAttribute('aria-valuenow')).toBe('0')
      expect(el.getAttribute('aria-label')).toBe('Progress')
      cleanupElement(el)
    })

    it('value 与 max 按 0..max 收敛且保持写入顺序无关', async () => {
      const el = createCircle()
      await waitForUpdate(el)

      el.value = 150
      el.max = 200
      await waitForUpdate(el)

      expect(el.value).toBe(150)
      expect(el.getAttribute('aria-valuenow')).toBe('150')
      expect(el.getAttribute('aria-valuemax')).toBe('200')

      el.max = 100
      await waitForUpdate(el)
      await waitForUpdate(el)

      expect(el.value).toBe(100)
      expect(el.getAttribute('value')).toBe('100')
      expect(el.getAttribute('aria-valuenow')).toBe('100')
      cleanupElement(el)
    })

    it('显式 aria-label 与 aria-labelledby 优先于内置名称', async () => {
      const labelled = createCircle({ 'aria-label': '同步进度' })
      const labelledBy = createCircle({ 'aria-labelledby': 'sync-heading' })
      await Promise.all([waitForUpdate(labelled), waitForUpdate(labelledBy)])

      expect(labelled.getAttribute('aria-label')).toBe('同步进度')
      expect(labelledBy.getAttribute('aria-label')).toBeNull()
      expect(labelledBy.getAttribute('aria-labelledby')).toBe('sync-heading')
      cleanupElement(labelled)
      cleanupElement(labelledBy)
    })
  })

  describe('枚举属性规范化与运行时脏 attribute 纠偏', () => {
    it('初始非法 variant 与 value-placement 回退并反射合法默认值', async () => {
      const el = createCircle({ variant: 'donut', 'value-placement': 'diagonal' })
      await waitForUpdate(el)

      expect(el.variant).toBe('ring')
      expect(el.getAttribute('variant')).toBe('ring')
      expect(el.valuePlacement).toBe('center')
      expect(el.getAttribute('value-placement')).toBe('center')
      cleanupElement(el)
    })

    it('挂载后处于默认值时写入非法 attribute 会立即纠偏', async () => {
      const el = createCircle()
      await waitForUpdate(el)

      el.setAttribute('variant', 'invalid-variant')
      el.setAttribute('value-placement', 'invalid-placement')
      await waitForUpdate(el)

      expect(el.variant).toBe('ring')
      expect(el.getAttribute('variant')).toBe('ring')
      expect(el.valuePlacement).toBe('center')
      expect(el.getAttribute('value-placement')).toBe('center')

      const unsafe = fromAny<{ variant: string; valuePlacement: string }, unknown>(el)
      unsafe.variant = 'bar'
      unsafe.valuePlacement = 'middle'
      await waitForUpdate(el)

      expect(el.variant).toBe('ring')
      expect(el.valuePlacement).toBe('center')
      cleanupElement(el)
    })
  })

  describe('show-value 与默认插槽协同', () => {
    it('未设 show-value 且无插槽时隐藏 value 容器并标记 data-empty-value', async () => {
      const el = createCircle({ value: '45' })
      await waitForUpdate(el)

      const base = query<HTMLElement>(el.shadowRoot, '[part="base"]')
      const value = query<HTMLElement>(el.shadowRoot, '[part="value"]')
      expect(base.hasAttribute('data-empty-value')).toBe(true)
      expect(value.hasAttribute('hidden')).toBe(true)
      expect(queryA11y(el, '[part="value"] > [aria-hidden="true"]')).toBeNull()
      cleanupElement(el)
    })

    it('show-value 显示四舍五入百分比，仅内置 span 带 aria-hidden', async () => {
      const el = createCircle({ value: '1', max: '3', 'show-value': '' })
      await waitForUpdate(el)

      const base = query<HTMLElement>(el.shadowRoot, '[part="base"]')
      const value = query<HTMLElement>(el.shadowRoot, '[part="value"]')
      const slot = query<HTMLSlotElement>(el.shadowRoot, '[part="value"] > slot')
      const percentSpan = query<HTMLElement>(el.shadowRoot, '[part="value"] > [aria-hidden="true"]')

      expect(base.hasAttribute('data-empty-value')).toBe(false)
      expect(value.hasAttribute('hidden')).toBe(false)
      expect(value.getAttribute('aria-hidden')).toBeNull()
      expect(slot.getAttribute('aria-hidden')).toBeNull()
      expect(percentSpan.getAttribute('aria-hidden')).toBe('true')
      expect(percentSpan.textContent?.trim()).toBe('33%')
      cleanupElement(el)
    })

    it('非空默认插槽自动展示并覆盖内置百分比，无需设置 show-value', async () => {
      const el = document.createElement('web-ui-progress-circle')
      el.value = 60
      el.showValue = true
      const custom = document.createElement('span')
      custom.textContent = '3/5'
      el.append(custom)
      document.body.append(el)
      await waitForUpdate(el)
      await waitForUpdate(el)

      const value = query<HTMLElement>(el.shadowRoot, '[part="value"]')
      expect(value.hasAttribute('hidden')).toBe(false)
      expect(queryA11y(el, '[part="value"] > [aria-hidden="true"]')).toBeNull()

      el.showValue = false
      await waitForUpdate(el)
      expect(value.hasAttribute('hidden')).toBe(false)
      cleanupElement(el)
    })

    it('纯空白文本插槽视为无内容，Text.data 动态修改与断连重连后仍保持响应', async () => {
      const el = document.createElement('web-ui-progress-circle')
      el.value = 50
      el.showValue = true
      const textNode = document.createTextNode('   ')
      el.append(textNode)
      document.body.append(el)
      await waitForUpdate(el)
      await waitForUpdate(el)

      expect(query<HTMLElement>(el.shadowRoot, '[part="value"] > [aria-hidden="true"]').textContent?.trim()).toBe('50%')

      textNode.data = '同步中'
      await Promise.resolve()
      await waitForUpdate(el)
      expect(queryA11y(el, '[part="value"] > [aria-hidden="true"]')).toBeNull()

      // 断连后重新挂载到 DOM，MutationObserver 应自动恢复
      el.remove()
      document.body.append(el)
      await waitForUpdate(el)

      textNode.data = '   '
      await Promise.resolve()
      await waitForUpdate(el)
      expect(query<HTMLElement>(el.shadowRoot, '[part="value"] > [aria-hidden="true"]').textContent?.trim()).toBe('50%')
      cleanupElement(el)
    })
  })
})
