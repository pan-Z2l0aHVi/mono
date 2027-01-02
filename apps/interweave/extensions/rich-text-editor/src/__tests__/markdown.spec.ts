import { $convertFromMarkdownString, $convertToMarkdownString } from '@lexical/markdown'
import { $createParagraphNode, $getRoot, PASTE_COMMAND } from 'lexical'
import { describe, expect, it } from 'vite-plus/test'

import manifest from '../../manifest.json'
import pkg from '../../package.json'
import { createRichTextEditor } from '../editor/create-rich-editor'
import { detectLossyMarkdown } from '../editor/markdown/fidelity'
import { RICH_TEXT_TRANSFORMERS } from '../editor/markdown/transformers'
import { ensureBuiltinWebComponentsRegistered } from '../editor/nodes/builtin-widgets'
import { sanitizeImageUrl } from '../editor/nodes/image-node'
import { sanitizeUrl } from '../editor/security'

function roundTripMarkdown(input: string): string {
  const { editor, dispose } = createRichTextEditor({ editable: true })
  try {
    editor.update(
      () => {
        $convertFromMarkdownString(input, RICH_TEXT_TRANSFORMERS)
      },
      { discrete: true }
    )
    let output = ''
    editor.getEditorState().read(() => {
      output = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
    })
    return output
  } finally {
    dispose()
  }
}

describe('manifest & package contract', () => {
  it('registers only .md suffix and keeps manifest/package versions in sync', () => {
    expect(manifest.id).toBe('builtin.rich-text-editor')
    expect(manifest.frontend.preview.entry).toBe('dist/index.mjs')
    expect(manifest.frontend.preview.fileExtensions).toEqual(['.md'])
    expect(manifest.version).toBe(pkg.version)
  })
})

describe('sanitizeUrl security', () => {
  it('allows safe http/https/mailto/hash/relative URLs', () => {
    expect(sanitizeUrl('https://example.com/docs?a=1#top')).toBe('https://example.com/docs?a=1#top')
    expect(sanitizeUrl('http://localhost:3000/test')).toBe('http://localhost:3000/test')
    expect(sanitizeUrl('mailto:dev@example.com')).toBe('mailto:dev@example.com')
    expect(sanitizeUrl('#section-1')).toBe('#section-1')
    expect(sanitizeUrl('./guide.md')).toBe('./guide.md')
    expect(sanitizeUrl('/docs/readme.md')).toBe('/docs/readme.md')
  })

  it('rejects javascript, data, vbscript, protocol-relative, control-char, and double-encoded XSS URLs', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeUrl('JAVASCRIPT:alert(1)')).toBeNull()
    expect(sanitizeUrl('java\tscript:alert(1)')).toBeNull()
    expect(sanitizeUrl('java\nscript:alert(1)')).toBeNull()
    expect(sanitizeUrl('&#106;avascript:alert(1)')).toBeNull()
    expect(sanitizeUrl('&amp;#x6a;avascript:alert(1)')).toBeNull()
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(sanitizeUrl('vbscript:msgbox(1)')).toBeNull()
    expect(sanitizeUrl('//evil.example.com/phish')).toBeNull()
    expect(sanitizeUrl('\\\\evil.example.com\\share')).toBeNull()
    expect(sanitizeUrl('\\/evil.example.com/phish')).toBeNull()
    expect(sanitizeUrl('/\\evil.example.com/phish')).toBeNull()
    expect(sanitizeUrl('\\evil.example.com/phish')).toBeNull()
    expect(sanitizeUrl('&#92;/evil.example.com/phish')).toBeNull()
    expect(sanitizeUrl('/&#92;evil.example.com/phish')).toBeNull()
    expect(sanitizeUrl('   ')).toBeNull()
  })
})

describe('GFM Markdown round-trip', () => {
  it('round-trips headings, inline formatting, lists, checklist, quote, code, hr, link, and table', () => {
    const sample = [
      '# 一级标题',
      '',
      '## 二级标题',
      '',
      '普通段落包含 **加粗**、*斜体*、~~删除线~~、`行内代码` 以及 [官网](https://example.com)。',
      '',
      '- 无序项一',
      '- 无序项二',
      '',
      '1. 有序项一',
      '2. 有序项二',
      '',
      '- [ ] 待办事项',
      '- [x] 已完成事项',
      '',
      '> 这是一段引用内容',
      '',
      '```ts',
      'const greeting = "hello"',
      '```',
      '',
      '---',
      '',
      '| 名称 | 状态 |',
      '| --- | --- |',
      '| Lexical | 就绪 |',
      '| Table | 支持 |'
    ].join('\n')

    const out = roundTripMarkdown(sample)
    expect(out).toContain('# 一级标题')
    expect(out).toContain('## 二级标题')
    expect(out).toContain('**加粗**')
    expect(out).toContain('*斜体*')
    expect(out).toContain('~~删除线~~')
    expect(out).toContain('`行内代码`')
    expect(out).toContain('[官网](https://example.com)')
    expect(out).toContain('- [ ] 待办事项')
    expect(out).toContain('- [x] 已完成事项')
    expect(out).toContain('> 这是一段引用内容')
    expect(out).toContain('```ts')
    expect(out).toContain('const greeting = "hello"')
    expect(out).toMatch(/^---$/m)
    expect(out).toContain('| 名称 | 状态 |')
    expect(out).toContain('| Lexical | 就绪 |')
  })

  it('preserves inline bold/code/link formatting inside GFM table cells', () => {
    const tbl = ['| 特性 | 说明 |', '| --- | --- |', '| **加粗** | `inline` 与 [文档](https://example.com) |'].join(
      '\n'
    )
    const out = roundTripMarkdown(tbl)
    expect(out).toContain('**加粗**')
    expect(out).toContain('`inline`')
    expect(out).toContain('[文档](https://example.com)')
  })

  it('round-trips borderless GFM tables without outer pipes and flags <br> inside them as lossy', () => {
    const borderless = ['A | B', '--- | ---', '1 | 2', '**3** | `4`'].join('\n')
    const out = roundTripMarkdown(borderless)
    expect(out).toContain('| A | B |')
    expect(out).toContain('| --- | --- |')
    expect(out).toContain('| 1 | 2 |')
    expect(out).toContain('| **3** | `4` |')
    expect(detectLossyMarkdown(borderless).isLossy).toBe(false)

    const borderlessWithBr = ['A | B', '--- | ---', 'line1<br>line2 | ok'].join('\n')
    const report = detectLossyMarkdown(borderlessWithBr)
    expect(report.isLossy).toBe(true)
    expect(report.findings.some(f => f.kind === 'table_br')).toBe(true)

    const alignedBordered = ['| A | B |', '| ---: | :---: |', '| 1 | 2 |'].join('\n')
    const alignedReport = detectLossyMarkdown(alignedBordered)
    expect(alignedReport.isLossy).toBe(true)
    expect(alignedReport.findings.some(f => f.kind === 'table_alignment')).toBe(true)

    const alignedBorderless = ['A | B', ':--- | ---:', '1 | 2'].join('\n')
    const alignedBorderlessReport = detectLossyMarkdown(alignedBorderless)
    expect(alignedBorderlessReport.isLossy).toBe(true)
    expect(alignedBorderlessReport.findings.some(f => f.kind === 'table_alignment')).toBe(true)
  })

  it('flags invalid enum attributes on registered web components as lossy and does not misclassify leading HR as frontmatter', () => {
    ensureBuiltinWebComponentsRegistered()
    const invalidEnumReport = detectLossyMarkdown('<iw-callout type="bogus">内容</iw-callout>')
    expect(invalidEnumReport.isLossy).toBe(true)
    expect(invalidEnumReport.findings.some(f => f.kind === 'web_component_extra_attrs')).toBe(true)

    const leadingHr = ['---', '', '普通段落含 ![图](a.png)', '', '---'].join('\n')
    const hrReport = detectLossyMarkdown(leadingHr)
    expect(hrReport.findings.some(f => f.kind === 'frontmatter')).toBe(false)
    expect(hrReport.findings.some(f => f.kind === 'image')).toBe(true)
  })

  it('degrades unsafe markdown link protocols to plain text during import', () => {
    const input = '点击 [危险链接](javascript:alert(1)) 与 [实体绕过](&#106;avascript:alert(2))'
    const out = roundTripMarkdown(input)
    expect(out).not.toContain('javascript:')
    expect(out).toContain('危险链接')
    expect(out).toContain('实体绕过')
  })
})

describe('detectLossyMarkdown fidelity scanner', () => {
  it('returns clean report for standard GFM and registered Web Component blocks', () => {
    ensureBuiltinWebComponentsRegistered()
    const clean = [
      '# 标题',
      '',
      '普通 **文本** 与 `![not-an-image](a.png)` 和 `<div>inline code</div>`。',
      '',
      '```html',
      '<!-- comment inside fenced code -->',
      '<script>alert(1)</script>',
      '```',
      '',
      '<iw-callout type="tip" title="提示">这是一条安全提示</iw-callout>'
    ].join('\n')

    const report = detectLossyMarkdown(clean)
    expect(report.isLossy).toBe(false)
    expect(report.findings).toEqual([])
  })

  it('detects frontmatter, images, comments, footnotes, reference links, raw html, autolinks, and table br', () => {
    ensureBuiltinWebComponentsRegistered()
    const lossy = [
      '---',
      'title: Doc',
      '---',
      '',
      '段落内嵌 ![封面](./cover.png) 图片',
      '',
      '<!-- hidden note -->',
      '',
      '脚注引用[^1] 与 [参考][ref] 和 <https://example.com>',
      '',
      '| A | B |',
      '| --- | --- |',
      '| line1<br>line2 | ok |',
      '',
      '<details><summary>折叠</summary>内容</details>',
      '',
      '[ref]: https://example.com',
      '[^1]: 脚注说明'
    ].join('\n')

    const report = detectLossyMarkdown(lossy)
    expect(report.isLossy).toBe(true)
    const kinds = new Set(report.findings.map(f => f.kind))
    expect(kinds.has('frontmatter')).toBe(true)
    expect(kinds.has('image')).toBe(true)
    expect(kinds.has('html_comment')).toBe(true)
    expect(kinds.has('footnote')).toBe(true)
    expect(kinds.has('reference_link')).toBe(true)
    expect(kinds.has('autolink')).toBe(true)
    expect(kinds.has('table_br')).toBe(true)
    expect(kinds.has('raw_html')).toBe(true)
  })

  it('flags unknown/forbidden attributes or nested HTML inside registered Web Component tags', () => {
    ensureBuiltinWebComponentsRegistered()
    const withExtraAttr = '<iw-callout type="info" onclick="alert(1)" unknown="x">内容</iw-callout>'
    const report1 = detectLossyMarkdown(withExtraAttr)
    expect(report1.isLossy).toBe(true)
    expect(report1.findings.some(f => f.kind === 'web_component_extra_attrs')).toBe(true)

    const withNestedHtml = '<iw-callout type="info">包含 <b>粗体</b> 标签</iw-callout>'
    const report2 = detectLossyMarkdown(withNestedHtml)
    expect(report2.isLossy).toBe(true)
    expect(report2.findings.some(f => f.kind === 'web_component_nested_html')).toBe(true)

    // Regression guard: multi-line nested HTML followed by short single-line nested HTML must report both (no regex lastIndex leak)
    const consecutive = [
      '<iw-callout type="info">',
      'very long text with <b>bold</b> tag inside',
      '</iw-callout>',
      '',
      '<iw-callout type="info"><b>x</b></iw-callout>'
    ].join('\n')
    const report3 = detectLossyMarkdown(consecutive)
    const nestedFinding = report3.findings.find(f => f.kind === 'web_component_nested_html')
    expect(nestedFinding?.count).toBe(2)
  })
})

describe('Markdown paste conversion', () => {
  it('converts pasted block Markdown and inline Markdown while ignoring code blocks and internal pastes', () => {
    const { editor, dispose } = createRichTextEditor({ editable: true })
    try {
      const makePasteEvent = (plain: string, types: string[] = ['text/plain']) => {
        let prevented = false
        return {
          clipboardData: {
            types,
            getData: (type: string) => (type === 'text/plain' ? plain : '')
          },
          preventDefault() {
            prevented = true
          },
          get prevented() {
            return prevented
          }
        } as unknown as ClipboardEvent & { readonly prevented: boolean }
      }

      // 1) Block Markdown paste converts heading + checklist into structured nodes
      editor.update(
        () => {
          const p = $createParagraphNode()
          $getRoot().clear().append(p)
          p.selectEnd()
        },
        { discrete: true }
      )
      const blockEvent = makePasteEvent('# 粘贴标题\n\n- [ ] 任务项')
      editor.update(
        () => {
          editor.dispatchCommand(PASTE_COMMAND, blockEvent)
        },
        { discrete: true }
      )
      expect(blockEvent.prevented).toBe(true)

      let exported = ''
      editor.getEditorState().read(() => {
        exported = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
      })
      expect(exported).toContain('# 粘贴标题')
      expect(exported).toContain('- [ ] 任务项')
      expect(
        editor
          .getEditorState()
          .toJSON()
          .root.children.some(c => c.type === 'heading')
      ).toBe(true)

      // 2) Inline Markdown paste keeps rich format inline
      editor.update(
        () => {
          const p = $createParagraphNode()
          $getRoot().clear().append(p)
          p.selectEnd()
        },
        { discrete: true }
      )
      const inlineEvent = makePasteEvent('点击 **加粗** 和 [链接](https://example.com)')
      editor.update(
        () => {
          editor.dispatchCommand(PASTE_COMMAND, inlineEvent)
        },
        { discrete: true }
      )
      expect(inlineEvent.prevented).toBe(true)
      editor.getEditorState().read(() => {
        exported = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
      })
      expect(exported).toContain('**加粗**')
      expect(exported).toContain('[链接](https://example.com)')

      // 3) Plain text and internal Lexical clipboard pastes are left to default handling
      const plainEvent = makePasteEvent('只是普通文本')
      editor.dispatchCommand(PASTE_COMMAND, plainEvent)
      expect(plainEvent.prevented).toBe(false)

      const internalEvent = makePasteEvent('# 内部复制', ['text/plain', 'application/x-lexical-editor'])
      editor.dispatchCommand(PASTE_COMMAND, internalEvent)
      expect(internalEvent.prevented).toBe(false)

      // 4) Inside a code block, pasted Markdown stays literal
      editor.update(
        () => {
          $convertFromMarkdownString('```md\n\n```', RICH_TEXT_TRANSFORMERS)
          const codeBlock = $getRoot().getFirstChild()
          codeBlock?.selectEnd()
        },
        { discrete: true }
      )
      const codePasteEvent = makePasteEvent('# 不要转换')
      editor.dispatchCommand(PASTE_COMMAND, codePasteEvent)
      expect(codePasteEvent.prevented).toBe(false)
    } finally {
      dispose()
    }
  })
})

describe('ImageNode markdown & URL safety', () => {
  it('round-trips Markdown image syntax and width/alignment HTML attributes', () => {
    expect(roundTripMarkdown('![架构图](https://example.com/arch.png)')).toContain(
      '![架构图](https://example.com/arch.png)'
    )
    const resized = roundTripMarkdown('<img src="/media/logo.png" alt="Logo" width="420" data-align="center" />')
    expect(resized).toContain('src="/media/logo.png"')
    expect(resized).toContain('alt="Logo"')
    expect(resized).toContain('width="420"')
    expect(resized).toContain('data-align="center"')
  })

  it('sanitizeImageUrl allows safe images and base64 raster data, rejects scripts and svg data URLs', () => {
    expect(sanitizeImageUrl('https://example.com/a.png')).toBe('https://example.com/a.png')
    expect(sanitizeImageUrl('/media/a.png')).toBe('/media/a.png')
    expect(sanitizeImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(sanitizeImageUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeImageUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(sanitizeImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
    expect(sanitizeImageUrl('   ')).toBeNull()
  })

  it('drops unsafe image URLs during import instead of emitting executable links', () => {
    const out = roundTripMarkdown('![x](javascript:alert(1))')
    expect(out).not.toContain('javascript:')
  })
})

describe('fidelity for ImageNode-supported syntax', () => {
  it('treats standalone Markdown images and supported <img> tags as lossless', () => {
    const clean = [
      '![架构图](https://example.com/arch.png)',
      '',
      '<img src="/media/logo.png" alt="Logo" width="420" data-align="center" />',
      '',
      '![示例](/tmp/a.png)'
    ].join('\n')
    const report = detectLossyMarkdown(clean)
    expect(report.findings.some(f => f.kind === 'image' || f.kind === 'raw_html')).toBe(false)
  })

  it('keeps inline images, titles, unsafe sources, and extra <img> attributes lossy', () => {
    expect(detectLossyMarkdown('文字 ![图](a.png) 文字').findings.some(f => f.kind === 'image')).toBe(true)
    expect(detectLossyMarkdown('![图](a.png "标题")').findings.some(f => f.kind === 'image')).toBe(true)
    expect(detectLossyMarkdown('![图](javascript:alert(1))').findings.some(f => f.kind === 'image')).toBe(true)
    const extraAttr = detectLossyMarkdown('<img src="a.png" onclick="alert(1)" />')
    expect(extraAttr.findings.some(f => f.kind === 'raw_html')).toBe(true)
  })
})
