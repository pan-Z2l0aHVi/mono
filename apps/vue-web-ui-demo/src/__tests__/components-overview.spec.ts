import {
  COMPONENT_SUBDOC_CATALOG,
  COMPONENTS_OVERVIEW_EXCLUDED_SLUGS,
  COMPONENTS_OVERVIEW_ITEMS
} from '@greypan/doc-demo-kit/web-ui-catalog'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import ComponentsOverview from '@/pages/components/index.vue'

const WRAPPER_SUBDOC_SLUGS = new Set(['button-group', 'checkbox-group', 'radio-group'])

let wrapper: VueWrapper | null = null

describe('Vue 组件总览聚合页覆盖契约', () => {
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  it('覆盖 COMPONENTS_OVERVIEW_ITEMS 全部 32 个原子组件与 8 个子组件，且不包含被排除的布局壳组件', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(ComponentsOverview, {
      global: {
        plugins: [pinia]
      }
    })
    const root = wrapper.get('[data-testid="components-overview"]').element

    const renderedSlugs = Array.from(root.querySelectorAll('[data-overview-component]')).map(el =>
      el.getAttribute('data-overview-component')
    )
    const expectedSlugs = COMPONENTS_OVERVIEW_ITEMS.map(item => item.slug)

    expect(renderedSlugs).toEqual(expect.arrayContaining(expectedSlugs))
    expect(new Set(renderedSlugs).size).toBe(expectedSlugs.length)

    for (const excluded of COMPONENTS_OVERVIEW_EXCLUDED_SLUGS) {
      expect(root.querySelector(`[data-overview-component="${excluded}"]`)).toBeNull()
      expect(root.querySelector(`web-ui-${excluded}`)).toBeNull()
    }

    for (const subdoc of COMPONENT_SUBDOC_CATALOG) {
      const subEl = root.querySelector(`web-ui-${subdoc.slug}`)
      expect(subEl, `缺少组合子组件 <web-ui-${subdoc.slug}>`).not.toBeNull()
      const isWrapper = WRAPPER_SUBDOC_SLUGS.has(subdoc.slug)
      const parentTag = `web-ui-${subdoc.canonicalParent}`
      const composedEl = isWrapper ? subEl!.querySelector(parentTag) : subEl!.closest(parentTag)
      expect({
        slug: subdoc.slug,
        parent: parentTag,
        relation: isWrapper ? 'wraps' : 'inside',
        composed: Boolean(composedEl)
      }).toEqual({
        slug: subdoc.slug,
        parent: parentTag,
        relation: isWrapper ? 'wraps' : 'inside',
        composed: true
      })
    }
  })
})
