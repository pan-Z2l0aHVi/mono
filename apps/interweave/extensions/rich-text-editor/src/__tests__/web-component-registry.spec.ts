import { $convertFromMarkdownString, $convertToMarkdownString } from '@lexical/markdown'
import { $getRoot } from 'lexical'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createRichTextEditor } from '../editor/create-rich-editor'
import { RICH_TEXT_TRANSFORMERS } from '../editor/markdown/transformers'
import { ensureBuiltinWebComponentsRegistered } from '../editor/nodes/builtin-widgets'
import {
  $isWebComponentNode,
  getWebComponentDefinition,
  registerWebComponent,
  unregisterWebComponent,
  WebComponentNode
} from '../editor/nodes/web-component-node'
import { sanitizeComponentAttributes } from '../editor/security'
import { filterSlashCommands, getSlashCommandItems } from '../editor/slash-commands'

const TEST_TAG = 'iw-test-badge'

afterEach(() => {
  unregisterWebComponent(TEST_TAG)
})

describe('WebComponentRegistry & WebComponentNode', () => {
  it('validates custom element tag names and supports register/get/unregister', () => {
    expect(() =>
      registerWebComponent({
        id: 'invalid',
        tag: 'div',
        attributes: []
      })
    ).toThrow(/Invalid custom element tag/)

    registerWebComponent({
      id: 'badge',
      tag: TEST_TAG,
      attributes: [
        { name: 'variant', type: 'enum', options: ['ok', 'warn'], defaultValue: 'ok' },
        { name: 'href', type: 'url' }
      ]
    })

    const def = getWebComponentDefinition(TEST_TAG)
    expect(def?.tag).toBe(TEST_TAG)
    expect(unregisterWebComponent(TEST_TAG)).toBe(true)
    expect(getWebComponentDefinition(TEST_TAG)).toBeUndefined()
  })

  it('sanitizes attributes with null-prototype dict, stripping forbidden and unsafe URL attributes', () => {
    const schema = [
      { name: 'type', type: 'enum' as const, options: ['info', 'tip'], defaultValue: 'info' },
      { name: 'href', type: 'url' as const },
      { name: 'title', type: 'string' as const }
    ]

    const rawAttrs = JSON.parse(
      '{"TYPE":"tip","title":"说明","href":"javascript:alert(1)","onclick":"evil()","style":"color:red","srcdoc":"<script>","__proto__":"polluted","constructor":"x"}'
    ) as Record<string, string>
    const { attributes, rejectedAttributes } = sanitizeComponentAttributes(rawAttrs, schema)

    expect(Object.getPrototypeOf(attributes)).toBeNull()
    expect(Object.keys(attributes)).not.toContain('__proto__')
    expect(attributes.type).toBe('tip')
    expect(attributes.title).toBe('说明')
    expect(attributes.href).toBeUndefined()
    expect(attributes.onclick).toBeUndefined()
    expect(attributes.style).toBeUndefined()
    expect(rejectedAttributes).toEqual(expect.arrayContaining(['onclick', 'style', 'href', '__proto__', 'constructor']))

    const invalidEnum = sanitizeComponentAttributes({ type: 'bogus' }, schema)
    expect(invalidEnum.attributes.type).toBe('info')
    expect(invalidEnum.rejectedAttributes).toContain('type')
  })

  it('round-trips <iw-callout> single-line, multi-line, and escaped closing tag bodies', () => {
    ensureBuiltinWebComponentsRegistered()
    const { editor, dispose } = createRichTextEditor({ editable: true })
    try {
      const md = [
        '<iw-callout type="warning" title="注意事项">请勿直接修改 &lt;/iw-callout&gt; 标记</iw-callout>',
        '',
        '```html',
        '<iw-callout type="info">代码块内的标签不应被解析为组件</iw-callout>',
        '```'
      ].join('\n')

      editor.update(
        () => {
          $convertFromMarkdownString(md, RICH_TEXT_TRANSFORMERS)
        },
        { discrete: true }
      )

      let wcCount = 0
      let wcContent = ''
      let wcType = ''
      editor.getEditorState().read(() => {
        for (const child of $getRoot().getChildren()) {
          if ($isWebComponentNode(child)) {
            wcCount++
            wcContent = child.getContent()
            wcType = child.getAttributes().type ?? ''
          }
        }
      })

      expect(wcCount).toBe(1)
      expect(wcType).toBe('warning')
      expect(wcContent).toBe('请勿直接修改 </iw-callout> 标记')

      let exported = ''
      editor.getEditorState().read(() => {
        exported = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
      })
      expect(exported).toContain(
        '<iw-callout type="warning" title="注意事项">请勿直接修改 &lt;/iw-callout&gt; 标记</iw-callout>'
      )
      expect(exported).toContain('```html')
    } finally {
      dispose()
    }
  })

  it('returns null from WebComponentNode.importDOM and renders <iw-callout> safely via textContent', () => {
    expect(WebComponentNode.importDOM()).toBeNull()
    ensureBuiltinWebComponentsRegistered()

    const el = document.createElement('iw-callout')
    el.setAttribute('type', 'danger')
    el.setAttribute('title', 'XSS Test')
    el.textContent = '<img src=x onerror=alert(1)>'
    document.body.appendChild(el)

    try {
      const shadow = el.shadowRoot
      expect(shadow).not.toBeNull()
      expect(shadow?.querySelector('img')).toBeNull()
      expect(shadow?.querySelector('.content')?.textContent).toBe('<img src=x onerror=alert(1)>')
      expect(shadow?.querySelector('.title')?.textContent).toBe('XSS Test')
    } finally {
      el.remove()
    }
  })

  it('limits callout/提示框 slash keywords to iw-callout and uses only tag/id for other custom components', () => {
    ensureBuiltinWebComponentsRegistered()
    registerWebComponent({
      id: 'badge',
      tag: TEST_TAG,
      attributes: []
    })

    const items = getSlashCommandItems()
    const calloutMatches = filterSlashCommands(items, '提示框').map(item => item.id)
    expect(calloutMatches).toContain('web-component:iw-callout')
    expect(calloutMatches).not.toContain(`web-component:${TEST_TAG}`)

    const calloutEnMatches = filterSlashCommands(items, 'callout').map(item => item.id)
    expect(calloutEnMatches).toContain('web-component:iw-callout')
    expect(calloutEnMatches).not.toContain(`web-component:${TEST_TAG}`)

    const badgeMatches = filterSlashCommands(items, 'badge').map(item => item.id)
    expect(badgeMatches).toContain(`web-component:${TEST_TAG}`)
  })
})
