import '..'
import '@/components/button-group'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, expectReflected, mountElement, query, spyEvents, waitForUpdate } from '@/shared/test-utils'

import type { WebUiButton } from '..'

const createButton = (text = ''): WebUiButton => {
  const el = mountElement<WebUiButton>('web-ui-button')
  if (text) el.textContent = text
  return el
}

/**
 * 只读公开渲染面：spinner 是 shadow 内渲染的 web-ui-icon（公开组件 tag），
 * 默认 slot 用于断言"消费者内容是否被投影"。不依赖内部 class。
 */
const parts = (el: WebUiButton) => ({
  spinner: el.shadowRoot?.querySelector('web-ui-icon') ?? null,
  defaultSlot: el.shadowRoot?.querySelector<HTMLSlotElement>('slot:not([name])') ?? null
})

const projectsMine = (el: WebUiButton): boolean => {
  const slot = parts(el).defaultSlot
  return (slot?.assignedNodes({ flatten: true }) ?? []).some(
    n => n instanceof Element && n.matches('[data-role="mine"]')
  )
}

afterEach(() => document.body.replaceChildren())
describe('WebUiButton 组件', () => {
  describe('属性: variant', () => {
    it('默认值为 glass，非法输入回退到默认值', async () => {
      const el = createButton()
      await waitForUpdate(el)
      expect(el.variant).toBe('glass')

      fromAny<Record<string, unknown>, unknown>(el).variant = 'unknown'
      await waitForUpdate(el)
      expect(el.variant).toBe('glass')

      cleanupElement(el)
    })

    it('设置后反射到 host 属性', async () => {
      const el = createButton()
      el.variant = 'primary'
      await waitForUpdate(el)
      expect(el.getAttribute('variant')).toBe('primary')

      el.variant = 'danger'
      await waitForUpdate(el)
      expect(el.getAttribute('variant')).toBe('danger')

      cleanupElement(el)
    })

    it('所有合法 variant 值生效', async () => {
      const values = ['primary', 'secondary', 'ghost', 'danger', 'glass'] as const
      for (const v of values) {
        const el = createButton()
        el.variant = v
        await waitForUpdate(el)
        expect(el.variant).toBe(v)
        expect(el.getAttribute('variant')).toBe(v)
        cleanupElement(el)
      }
    })
  })

  describe('原生 button 契约', () => {
    it('type 默认 button，非法值规范化为 button 并映射到内部 button', async () => {
      const el = createButton('OK')
      await waitForUpdate(el)
      const inner = el.shadowRoot?.querySelector('button')
      expect(el.type).toBe('button')
      expect(inner?.type).toBe('button')

      fromAny<Record<string, unknown>, unknown>(el).type = 'invalid'
      await waitForUpdate(el)
      expect(el.type).toBe('button')
      expect(el.getAttribute('type')).toBe('button')
      expect(inner?.type).toBe('button')

      el.type = 'submit'
      await waitForUpdate(el)
      expect(inner?.type).toBe('submit')
      cleanupElement(el)
    })

    it('将文档化的可访问名称映射到内部 button', async () => {
      const el = createButton()
      el.setAttribute('aria-label', 'Close')
      await waitForUpdate(el)
      const inner = el.shadowRoot?.querySelector('button')
      expect(inner?.getAttribute('aria-label')).toBe('Close')
      cleanupElement(el)
    })

    it('将展开状态映射到内部 button，但不跨 shadow root 转发 aria-controls', async () => {
      const panel = document.createElement('div')
      panel.id = 'panel-id'
      document.body.append(panel)

      const el = createButton()
      el.setAttribute('aria-expanded', 'false')
      el.setAttribute('aria-controls', 'panel-id')
      await waitForUpdate(el)

      const inner = el.shadowRoot?.querySelector('button')
      expect(inner?.getAttribute('aria-expanded')).toBe('false')
      expect(el.getAttribute('aria-controls')).toBe('panel-id')
      expect(inner?.hasAttribute('aria-controls')).toBe(false)

      el.setAttribute('aria-expanded', 'true')
      await waitForUpdate(el)
      expect(inner?.getAttribute('aria-expanded')).toBe('true')
      cleanupElement(el)
      panel.remove()
    })

    it('将按下状态映射到内部 button', async () => {
      const el = createButton()
      el.setAttribute('aria-pressed', 'false')
      await waitForUpdate(el)

      const inner = el.shadowRoot?.querySelector('button')
      expect(inner?.getAttribute('aria-pressed')).toBe('false')

      el.setAttribute('aria-pressed', 'mixed')
      await waitForUpdate(el)
      expect(inner?.getAttribute('aria-pressed')).toBe('mixed')
      cleanupElement(el)
    })

    // 禁用只有 disabled 一条路径：aria-disabled 既不转发也不参与行为判断。
    it('不转发 aria-disabled，也不因此阻断 click', async () => {
      const el = createButton()
      el.setAttribute('aria-disabled', 'true')
      await waitForUpdate(el)

      const inner = el.shadowRoot?.querySelector('button')
      expect(inner?.hasAttribute('aria-disabled')).toBe(false)
      expect(inner?.disabled).toBe(false)

      const [events] = spyEvents(el, 'click')
      expect(inner).not.toBeNull()
      inner!.click()
      expect(events).toHaveLength(1)
      cleanupElement(el)
    })

    it('disabled=true 也阻止从组件宿主派发的 click', async () => {
      const el = createButton()
      el.disabled = true
      await waitForUpdate(el)

      const wrapper = document.createElement('div')
      wrapper.append(el)
      let bubbledClicks = 0
      wrapper.addEventListener('click', () => bubbledClicks++)

      el.click()
      expect(bubbledClicks).toBe(0)

      el.disabled = false
      await waitForUpdate(el)
      el.click()
      expect(bubbledClicks).toBe(1)
      cleanupElement(el)
      wrapper.remove()
    })

    it('将宿主 tabindex 同步到内部 button，移除属性后恢复原生默认', async () => {
      const el = createButton('OK')
      await waitForUpdate(el)
      const inner = el.shadowRoot?.querySelector('button')
      expect(inner?.hasAttribute('tabindex')).toBe(false)

      el.setAttribute('tabindex', '-1')
      await waitForUpdate(el)
      expect(inner?.getAttribute('tabindex')).toBe('-1')

      el.tabIndex = 0
      await waitForUpdate(el)
      expect(inner?.getAttribute('tabindex')).toBe('0')

      el.removeAttribute('tabindex')
      await waitForUpdate(el)
      expect(inner?.hasAttribute('tabindex')).toBe(false)
      cleanupElement(el)
    })

    it('将 data-* 保留在组件宿主而不复制到内部 button', async () => {
      const el = createButton()
      el.setAttribute('data-testid', 'save')
      await waitForUpdate(el)
      expect(el.getAttribute('data-testid')).toBe('save')
      expect(el.shadowRoot?.querySelector('button')?.hasAttribute('data-testid')).toBe(false)
      cleanupElement(el)
    })
  })

  describe('属性: disabled', () => {
    it('属性反射到 host，初始值为 false', async () => {
      const el = createButton()
      expectReflected(el, 'disabled', false)
      expect(el.disabled).toBe(false)

      el.disabled = true
      await waitForUpdate(el)
      expectReflected(el, 'disabled', true)
      expect(el.disabled).toBe(true)

      cleanupElement(el)
    })

    it('disabled 为 true 时阻止 click 事件', async () => {
      const el = createButton('OK')
      el.disabled = true
      await waitForUpdate(el)

      const [events] = spyEvents(el, 'click')
      query<HTMLButtonElement>(el.shadowRoot, 'button').click()
      expect(events).toHaveLength(0)

      cleanupElement(el)
    })
  })

  describe('属性: loading', () => {
    it('loading 属性反射到 host', async () => {
      const el = createButton()
      expectReflected(el, 'loading', false)
      expect(el.loading).toBe(false)

      el.loading = true
      await waitForUpdate(el)
      expectReflected(el, 'loading', true)
      expect(el.loading).toBe(true)

      cleanupElement(el)
    })

    it('loading 为 true 时阻止 click 事件', async () => {
      const el = createButton('OK')
      el.loading = true
      await waitForUpdate(el)

      const [events] = spyEvents(el, 'click')
      query<HTMLButtonElement>(el.shadowRoot, 'button').click()
      expect(events).toHaveLength(0)

      cleanupElement(el)
    })
  })

  describe('属性: icon', () => {
    it('icon 属性反射到 host', async () => {
      const el = createButton()
      expectReflected(el, 'icon', false)
      expect(el.icon).toBe(false)

      el.icon = true
      await waitForUpdate(el)
      expectReflected(el, 'icon', true)
      expect(el.icon).toBe(true)

      cleanupElement(el)
    })
  })

  describe('组合: icon + loading', () => {
    it('icon 模式下 loading spinner 替换默认 slot 内容，只渲染 spinner', async () => {
      const el = createButton()
      el.setAttribute('icon', '')
      el.innerHTML = '<web-ui-icon data-role="mine"></web-ui-icon>'
      el.loading = true
      await waitForUpdate(el)

      const { spinner, defaultSlot } = parts(el)
      expect(spinner).toBeTruthy()
      expect(defaultSlot).toBeNull()
      cleanupElement(el)
    })

    it('icon 模式未 loading 时仍投影默认 slot 且不渲染 spinner', async () => {
      const el = createButton()
      el.setAttribute('icon', '')
      el.innerHTML = '<web-ui-icon data-role="mine"></web-ui-icon>'
      await waitForUpdate(el)

      const { spinner, defaultSlot } = parts(el)
      expect(spinner).toBeNull()
      expect(defaultSlot).toBeTruthy()
      expect(projectsMine(el)).toBe(true)
      cleanupElement(el)
    })

    it('icon + loading 恢复 false 后默认 slot 内容恢复投影', async () => {
      const el = createButton()
      el.setAttribute('icon', '')
      el.innerHTML = '<web-ui-icon data-role="mine"></web-ui-icon>'
      el.loading = true
      await waitForUpdate(el)
      expect(parts(el).spinner).toBeTruthy()

      el.loading = false
      await waitForUpdate(el)

      expect(parts(el).spinner).toBeNull()
      expect(parts(el).defaultSlot).toBeTruthy()
      expect(projectsMine(el)).toBe(true)
      cleanupElement(el)
    })

    it('非 icon 模式 loading 时 spinner 与默认 slot 并存', async () => {
      const el = createButton('Loading')
      el.loading = true
      await waitForUpdate(el)

      const { spinner, defaultSlot } = parts(el)
      expect(spinner).toBeTruthy()
      expect(defaultSlot).toBeTruthy()
      cleanupElement(el)
    })

    it('非 icon 模式 loading 时 spinner 替换 prefix slot，保留默认与 suffix slot，恢复后还原 prefix', async () => {
      const el = createButton()
      el.innerHTML =
        '<web-ui-icon slot="prefix" data-role="prefix"></web-ui-icon>确认<web-ui-icon slot="suffix" data-role="suffix"></web-ui-icon>'
      await waitForUpdate(el)

      expect(el.shadowRoot?.querySelector('slot[name="prefix"]')).toBeTruthy()
      expect(el.shadowRoot?.querySelector('slot[name="suffix"]')).toBeTruthy()

      el.loading = true
      await waitForUpdate(el)

      expect(parts(el).spinner).toBeTruthy()
      expect(el.shadowRoot?.querySelector('slot[name="prefix"]')).toBeNull()
      expect(parts(el).defaultSlot).toBeTruthy()
      expect(el.shadowRoot?.querySelector('slot[name="suffix"]')).toBeTruthy()

      el.loading = false
      await waitForUpdate(el)

      expect(parts(el).spinner).toBeNull()
      const prefixSlot = el.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="prefix"]')
      expect(prefixSlot).toBeTruthy()
      expect(
        (prefixSlot?.assignedNodes({ flatten: true }) ?? []).some(
          n => n instanceof Element && n.matches('[data-role="prefix"]')
        )
      ).toBe(true)
      cleanupElement(el)
    })

    it('icon + loading 阻断 click，保持不可点击语义', async () => {
      const el = createButton()
      el.setAttribute('icon', '')
      el.loading = true
      await waitForUpdate(el)

      const [events] = spyEvents(el, 'click')
      query<HTMLButtonElement>(el.shadowRoot, 'button').click()
      expect(events).toHaveLength(0)

      const inner = el.shadowRoot?.querySelector('button')
      expect(inner?.disabled).toBe(true)
      cleanupElement(el)
    })

    it('disabled + icon + loading 仍阻断 click', async () => {
      const el = createButton()
      el.setAttribute('icon', '')
      el.disabled = true
      el.loading = true
      await waitForUpdate(el)

      const [events] = spyEvents(el, 'click')
      query<HTMLButtonElement>(el.shadowRoot, 'button').click()
      expect(events).toHaveLength(0)
      cleanupElement(el)
    })
  })

  describe('组内分割线', () => {
    /**
     * 分割线是 aria-hidden 的装饰，但它多渲染一条就是视觉缺陷。宿主 button 自身没有
     * 公开属性表达「我在组里且是不是末位」，只能通过真实 button-group 上下文驱动。
     * 渲染规则见 `button/index.ts` 的 `groupContext && !groupContext.isLast`。
     *
     * `.group-divider` 是内部 class（aria-hidden 装饰没有角色可寻，无可替换锚）：
     * 视觉规则（1px 竖线、颜色取 border token）由 button.browser.spec.ts 的行为用例
     * 承担；本组只在 jsdom 钉渲染/不渲染的结构事实，与 browser 侧互为补充。
     */
    const dividerOf = (button: WebUiButton): Element | null =>
      button.shadowRoot?.querySelector('[aria-hidden="true"].group-divider') ?? null

    it('组内非末位渲染分割线，末位不渲染；离组后都不渲染', async () => {
      const group = document.createElement('web-ui-button-group')
      group.innerHTML = '<web-ui-button>A</web-ui-button><web-ui-button>B</web-ui-button>'
      document.body.append(group)
      await waitForUpdate(group)

      const [first, second] = [...group.querySelectorAll<WebUiButton>('web-ui-button')]
      await Promise.all([first.updateComplete, second.updateComplete])

      expect(dividerOf(first), '非末位应渲染分割线').not.toBeNull()
      expect(dividerOf(second), '末位不应渲染分割线').toBeNull()

      const container = document.createElement('div')
      document.body.append(container)
      container.append(first)
      await Promise.all([first.updateComplete, waitForUpdate(group)])

      expect(dividerOf(first), '离组后不应再渲染分割线').toBeNull()

      cleanupElement(container)
      cleanupElement(group)
    })
  })

  describe('属性: full', () => {
    it('full 属性反射到 host', async () => {
      const el = createButton()
      expectReflected(el, 'full', false)
      expect(el.full).toBe(false)

      el.full = true
      await waitForUpdate(el)
      expectReflected(el, 'full', true)
      expect(el.full).toBe(true)

      cleanupElement(el)
    })
  })

  describe('事件: click', () => {
    // 存活覆盖：内联 button 的 click 冒泡成宿主 click 只判一次。同一条契约只写一遍，
    // 否则等于把「整组可被删掉而不被发现」的口子留在测试里。
    it('点击内部 button 派发一次宿主 click', async () => {
      const el = createButton('OK')
      await waitForUpdate(el)

      const [events] = spyEvents(el, 'click')
      query<HTMLButtonElement>(el.shadowRoot, 'button').click()
      expect(events).toHaveLength(1)

      cleanupElement(el)
    })
  })

  describe('插槽', () => {
    it('默认 slot 投影消费者内容', async () => {
      const el = createButton()
      el.innerHTML = '<span data-role="mine">Click Me</span>'
      await waitForUpdate(el)

      // 断言不读回自己写的 light DOM（`el.textContent` 等于刚写进去的那串，组件怎么改都红不了）。
      // 消费者真正依赖的是内容被投影进 shadow 的默认 slot。
      expect(projectsMine(el)).toBe(true)

      cleanupElement(el)
    })

    it('投影 prefix 与 suffix 命名 slot', async () => {
      const el = createButton()
      el.innerHTML = '<span slot="prefix">前</span>OK<span slot="suffix">后</span>'
      await waitForUpdate(el)

      const prefix = el.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="prefix"]')
      const suffix = el.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="suffix"]')
      expect(prefix?.assignedElements()[0]?.textContent).toBe('前')
      expect(suffix?.assignedElements()[0]?.textContent).toBe('后')

      cleanupElement(el)
    })
  })
})
