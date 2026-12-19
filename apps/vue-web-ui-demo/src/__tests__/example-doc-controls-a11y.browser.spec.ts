import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { nextTick } from 'vue'

import ExampleDoc from '@/components/example-doc/index.vue'
import { ensureExampleDoc, loadDemoLocale } from '@/i18n/locale'

let wrapper: VueWrapper | null = null

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

function hasAccessibleName(el: Element): boolean {
  if (el.getAttribute('aria-label')?.trim()) return true
  const labelledby = el.getAttribute('aria-labelledby')?.trim()
  if (labelledby) {
    const ids = labelledby.split(/\s+/)
    if (ids.some(id => Boolean(document.getElementById(id)?.textContent?.trim()))) return true
  }
  if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim()) return true
  if (el.closest('label')?.textContent?.trim()) return true
  return false
}

describe('示例文档控件可访问名称（浏览器）', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const component of ['select', 'multi-select', 'autocomplete', 'combobox'] as const) {
      it(`${locale} / ${component} 示例中的每个控件都有可访问名称`, async () => {
        await loadDemoLocale(locale, false)
        await ensureExampleDoc(component)
        wrapper = mount(ExampleDoc, { props: { component }, attachTo: document.body })
        await nextTick()

        await expect
          .poll(
            () =>
              wrapper!.element.querySelectorAll(
                'web-ui-select, web-ui-multi-select, web-ui-autocomplete, web-ui-combobox'
              ).length
          )
          .toBeGreaterThan(0)

        const controls = [
          ...wrapper.element.querySelectorAll(
            'web-ui-select, web-ui-multi-select, web-ui-autocomplete, web-ui-combobox'
          )
        ]
        const unnamed = controls
          .filter(el => !hasAccessibleName(el))
          .map(el => el.outerHTML.split('\n')[0]?.slice(0, 120))
        expect(unnamed).toEqual([])
      })
    }
  }
})
