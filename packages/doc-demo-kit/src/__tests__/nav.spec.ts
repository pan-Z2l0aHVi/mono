import { describe, expect, it } from 'vite-plus/test'

import { isComponentGroupActive, isNavActive } from '../nav'
import {
  COMPONENT_SUBDOC_CATALOG,
  findComponentRoute,
  findComponentSubdoc,
  NAV_SECTIONS,
  resolveLegacyComponentRedirect,
  routeExampleDocs
} from '../web-ui-catalog'

const COMPONENT_PATHS = [
  '/components/button',
  '/components/icon',
  '/components/layout',
  '/components/back-top',
  '/components/theme',
  '/components/input',
  '/components/textarea',
  '/components/input-number',
  '/components/select',
  '/components/multi-select',
  '/components/autocomplete',
  '/components/combobox',
  '/components/switch',
  '/components/slider',
  '/components/radio',
  '/components/checkbox',
  '/components/segmented',
  '/components/collapse',
  '/components/editable-text',
  '/components/empty',
  '/components/grouped-text',
  '/components/middle-ellipsis',
  '/components/svg-draw-lines',
  '/components/avatar',
  '/components/badge',
  '/components/dialog',
  '/components/drawer',
  '/components/tooltip',
  '/components/popover',
  '/components/dropdown',
  '/components/context-menu',
  '/components/toast',
  '/components/image-preview',
  '/components/shake',
  '/components/spinner',
  '/components/progress',
  '/components/progress-circle'
]

describe('导航数据', () => {
  it('章节按通用、布局、表单、展示、反馈的顺序出现', () => {
    expect(NAV_SECTIONS.map(section => section.id)).toEqual(['general', 'layout', 'form', 'display', 'feedback'])
  })

  it('组件页路径与顺序就是两端共享的导航契约', () => {
    expect(NAV_SECTIONS.flatMap(section => section.items.map(item => item.path))).toEqual(COMPONENT_PATHS)
  })

  it('条目标签是组件名，两版都不译；zhName 是搜索关键词，不是渲染文案', () => {
    const items = NAV_SECTIONS.flatMap(section => section.items)
    expect(items[0]).toEqual({
      path: '/components/button',
      label: 'Button',
      zhName: '按钮',
      docs: ['button', 'button-group']
    })
    expect(items.at(-1)).toEqual({ path: '/components/progress-circle', label: 'ProgressCircle', zhName: '环形进度' })
    for (const item of items) {
      expect(item.label.length).toBeGreaterThan(0)
      expect(item.zhName.length).toBeGreaterThan(0)
    }
  })

  it('routeExampleDocs 父路由仅预载主文档，子路由校验合法归属后仅预载子文档，非法组合返回空', () => {
    expect(routeExampleDocs('/components/button')).toEqual(['button'])
    expect(routeExampleDocs('/components/button/')).toEqual(['button'])
    expect(routeExampleDocs('/components/button/button-group')).toEqual(['button-group'])
    expect(routeExampleDocs('/components/button/button-group/')).toEqual(['button-group'])
    expect(routeExampleDocs('/components/dropdown')).toEqual(['dropdown'])
    expect(routeExampleDocs('/components/dropdown/dropdown-item')).toEqual(['dropdown-item'])
    expect(routeExampleDocs('/components/context-menu/dropdown-item')).toEqual(['dropdown-item'])
    expect(routeExampleDocs('/components/select/option')).toEqual(['option'])
    expect(routeExampleDocs('/components/multi-select/option')).toEqual(['option'])
    expect(routeExampleDocs('/components/autocomplete/option')).toEqual(['option'])
    expect(routeExampleDocs('/components/combobox/option')).toEqual(['option'])
    expect(routeExampleDocs('/components/button/option')).toEqual([])
    expect(routeExampleDocs('/components/option')).toEqual([])
    expect(routeExampleDocs('/components/input')).toEqual(['input'])
    expect(routeExampleDocs('/home')).toEqual([])
    expect(routeExampleDocs('/changelog')).toEqual([])
  })

  it('findComponentRoute 与 findComponentSubdoc 精确校验父/子路由，resolveLegacyComponentRedirect 返回 8 个旧子 URL 规范路径', () => {
    expect(findComponentRoute('button')).toEqual({
      slug: 'button',
      path: '/components/button',
      title: 'Button',
      docs: ['button'],
      subdocs: [
        {
          slug: 'button-group',
          parentSlug: 'button',
          path: '/components/button/button-group',
          title: 'ButtonGroup',
          zhName: '按钮组',
          doc: 'button-group'
        }
      ]
    })
    expect(findComponentRoute('input')).toEqual({
      slug: 'input',
      path: '/components/input',
      title: 'Input',
      docs: ['input'],
      subdocs: []
    })
    expect(findComponentRoute('/components/button')).toEqual(findComponentRoute('button'))
    expect(findComponentRoute('/components/button/')).toEqual(findComponentRoute('button'))
    expect(findComponentRoute('/components/button//')).toBeUndefined()
    expect(findComponentRoute('/components/button/extra')).toBeUndefined()
    expect(findComponentRoute('/home')).toBeUndefined()
    expect(findComponentRoute('')).toBeUndefined()
    expect(findComponentRoute('non-existent')).toBeUndefined()

    expect(findComponentSubdoc('select', 'option')?.title).toBe('Option')
    expect(findComponentSubdoc('/components/multi-select/option')?.parentSlug).toBe('multi-select')
    expect(findComponentSubdoc('/components/autocomplete/option')?.parentSlug).toBe('autocomplete')
    expect(findComponentSubdoc('/components/combobox/option')?.parentSlug).toBe('combobox')
    expect(findComponentSubdoc('button', 'option')).toBeUndefined()
    expect(findComponentSubdoc('button', 'button')).toBeUndefined()

    expect(COMPONENT_SUBDOC_CATALOG).toHaveLength(8)
    expect(resolveLegacyComponentRedirect('option')).toBe('/components/select/option')
    expect(resolveLegacyComponentRedirect('/components/button-group')).toBe('/components/button/button-group')
    expect(resolveLegacyComponentRedirect('/components/dropdown-header/')).toBe('/components/dropdown/dropdown-header')
    expect(resolveLegacyComponentRedirect('button')).toBeUndefined()

    expect(isComponentGroupActive('/components/button', '/components/button')).toBe(true)
    expect(isComponentGroupActive('/components/button/button-group', '/components/button')).toBe(true)
    expect(isComponentGroupActive('/components/buttons', '/components/button')).toBe(false)
  })
})

describe('导航激活判定', () => {
  it('精确匹配或带尾斜杠才算激活', () => {
    expect(isNavActive('/components/button', '/components/button')).toBe(true)
    expect(isNavActive('/components/button/', '/components/button')).toBe(true)
    expect(isNavActive('/changelog', '/changelog')).toBe(true)
  })

  it('前缀、多余斜杠与其他路径都不算激活', () => {
    expect(isNavActive('/components/button/extra', '/components/button')).toBe(false)
    expect(isNavActive('/components/buttons', '/components/button')).toBe(false)
    expect(isNavActive('/components/button//', '/components/button')).toBe(false)
    expect(isNavActive('/', '/home')).toBe(false)
    expect(isNavActive('/home', '/components/button')).toBe(false)
  })
})
