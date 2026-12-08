import { renderMetaModule } from '@greypan/md-to-meta'
import { describe, expect, it } from 'vite-plus/test'

import { extractSandboxEntriesFromMetaSource } from '../vite'

describe('extractSandboxEntriesFromMetaSource', () => {
  it('与 md-to-meta renderMetaModule 互测：仅收录 !derived 且带 sandbox 与 path 的代码块', () => {
    const metaJs = renderMetaModule([
      { label: 'h1', id: 'section-1', content: 'number' },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'sandbox',
        path: './codeblock/111111111111.ts',
        content: '<pre>const a = 1</pre>'
      },
      {
        label: 'codeblock',
        lang: 'js',
        derived: true,
        content: '<pre>const a = 1</pre>'
      },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'no-derive',
        path: './codeblock/222222222222.ts',
        content: '<pre>type T = number</pre>'
      },
      {
        label: 'codeblock',
        lang: 'ts',
        meta: 'sandbox no-derive',
        path: './codeblock/333333333333.ts',
        content: '<pre>const b = 2</pre>'
      }
    ])

    const entries = extractSandboxEntriesFromMetaSource(metaJs, 'js-kit', 'src/generated/js-kit')
    expect(entries).toEqual([
      { id: 'js-kit/111111111111', importPath: '/src/generated/js-kit/codeblock/111111111111.ts' },
      { id: 'js-kit/333333333333', importPath: '/src/generated/js-kit/codeblock/333333333333.ts' }
    ])
  })
})
