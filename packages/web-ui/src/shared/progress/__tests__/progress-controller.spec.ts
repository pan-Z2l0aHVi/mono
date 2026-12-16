import { html, LitElement } from 'lit'
import { property } from 'lit/decorators.js'
import { describe, expect, it } from 'vite-plus/test'

import { cleanupElement, waitForUpdate } from '@/shared/test-utils'

import {
  computeProgressPercent,
  defineProgressController,
  formatProgressValueText,
  normalizeProgressMax,
  normalizeProgressValue,
  PROGRESS_DEFAULT_MAX,
  PROGRESS_MAX_SAFE
} from '..'

const HOST_TAG = 'test-progress-controller-host'

class TestProgressHost extends LitElement {
  readonly controller = defineProgressController().make({ host: this })

  @property({ type: Number, reflect: true })
  get value(): number {
    return this.controller.getValue()
  }

  set value(v: number) {
    this.controller.setValue(v)
  }

  @property({ type: Number, reflect: true })
  get max(): number {
    return this.controller.getMax()
  }

  set max(v: number) {
    this.controller.setMax(v)
  }

  override render() {
    return html`${this.controller.getValueText()}`
  }
}

if (!customElements.get(HOST_TAG)) {
  customElements.define(HOST_TAG, TestProgressHost)
}

function mountHost(attrs?: Record<string, string>): TestProgressHost {
  const el = document.createElement(HOST_TAG) as TestProgressHost
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      el.setAttribute(key, val)
    }
  }
  document.body.append(el)
  return el
}

describe('shared/progress 公共进度能力', () => {
  describe('纯计算函数', () => {
    it('normalizeProgressValue 将非法与负值回退为 0，并限制在 MAX_SAFE_INTEGER 内', () => {
      expect(normalizeProgressValue(0)).toBe(0)
      expect(normalizeProgressValue(42.5)).toBe(42.5)
      expect(normalizeProgressValue(-10)).toBe(0)
      expect(normalizeProgressValue(Number.NaN)).toBe(0)
      expect(normalizeProgressValue(Number.POSITIVE_INFINITY)).toBe(0)
      expect(normalizeProgressValue('50')).toBe(0)
      expect(normalizeProgressValue(PROGRESS_MAX_SAFE + 1000)).toBe(PROGRESS_MAX_SAFE)
    })

    it('normalizeProgressMax 将非正与非有限值回退为 100', () => {
      expect(normalizeProgressMax(200)).toBe(200)
      expect(normalizeProgressMax(0)).toBe(PROGRESS_DEFAULT_MAX)
      expect(normalizeProgressMax(-5)).toBe(PROGRESS_DEFAULT_MAX)
      expect(normalizeProgressMax(Number.NaN)).toBe(PROGRESS_DEFAULT_MAX)
      expect(normalizeProgressMax(Number.POSITIVE_INFINITY)).toBe(PROGRESS_DEFAULT_MAX)
      expect(normalizeProgressMax('100')).toBe(PROGRESS_DEFAULT_MAX)
    })

    it('computeProgressPercent 与 formatProgressValueText 正确处理边界与四舍五入', () => {
      expect(computeProgressPercent(0, 100)).toBe(0)
      expect(computeProgressPercent(1, 3)).toBeCloseTo(33.3333, 3)
      expect(computeProgressPercent(250, 100)).toBe(100)
      expect(computeProgressPercent(-20, 0)).toBe(0)

      expect(formatProgressValueText(0)).toBe('0%')
      expect(formatProgressValueText(100 / 3)).toBe('33%')
      expect(formatProgressValueText(200 / 3)).toBe('67%')
      expect(formatProgressValueText(100)).toBe('100%')
    })
  })

  describe('defineProgressController', () => {
    it('挂载后自动同步 progressbar ARIA 与内置英文名称', async () => {
      const el = mountHost({ value: '15', max: '60' })
      await waitForUpdate(el)

      expect(el.getAttribute('role')).toBe('progressbar')
      expect(el.getAttribute('aria-valuemin')).toBe('0')
      expect(el.getAttribute('aria-valuemax')).toBe('60')
      expect(el.getAttribute('aria-valuenow')).toBe('15')
      expect(el.getAttribute('aria-label')).toBe('Progress')
      expect(el.controller.getPercent()).toBe(25)
      expect(el.controller.getValueText()).toBe('25%')
      cleanupElement(el)
    })

    it('先写 value 后写 max 保留区间内原值，超出上限在 updated 后夹紧并反射', async () => {
      const el = mountHost()
      await waitForUpdate(el)

      el.value = 120
      el.max = 200
      await waitForUpdate(el)
      expect(el.value).toBe(120)
      expect(el.getAttribute('aria-valuenow')).toBe('120')
      expect(el.getAttribute('aria-valuemax')).toBe('200')

      el.max = 80
      await waitForUpdate(el)
      await waitForUpdate(el)
      expect(el.value).toBe(80)
      expect(el.getAttribute('value')).toBe('80')
      expect(el.getAttribute('aria-valuenow')).toBe('80')
      cleanupElement(el)
    })

    it('挂载且处于默认值后写入非法 value / max attribute 时立即纠偏反射', async () => {
      const el = mountHost()
      await waitForUpdate(el)

      el.setAttribute('value', '-12')
      expect(el.value).toBe(0)
      expect(el.getAttribute('value')).toBe('0')

      el.setAttribute('value', 'not-a-number')
      expect(el.value).toBe(0)
      expect(el.getAttribute('value')).toBe('0')

      el.setAttribute('max', '0')
      expect(el.max).toBe(100)
      expect(el.getAttribute('max')).toBe('100')

      el.setAttribute('max', 'Infinity')
      expect(el.max).toBe(100)
      expect(el.getAttribute('max')).toBe('100')
      cleanupElement(el)
    })

    it('动态追加 aria-labelledby 时移除内置 aria-label，不误删外部显式 aria-label', async () => {
      const autoLabelled = mountHost()
      await waitForUpdate(autoLabelled)
      expect(autoLabelled.getAttribute('aria-label')).toBe('Progress')

      autoLabelled.setAttribute('aria-labelledby', 'task-title')
      await Promise.resolve()
      expect(autoLabelled.getAttribute('aria-label')).toBeNull()
      expect(autoLabelled.getAttribute('aria-labelledby')).toBe('task-title')

      const customLabelled = mountHost({ 'aria-label': '同步进度' })
      await waitForUpdate(customLabelled)
      customLabelled.setAttribute('aria-labelledby', 'other-title')
      await Promise.resolve()
      expect(customLabelled.getAttribute('aria-label')).toBe('同步进度')

      cleanupElement(autoLabelled)
      cleanupElement(customLabelled)
    })
  })
})
