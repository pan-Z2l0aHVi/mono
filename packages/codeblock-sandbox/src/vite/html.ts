import path from 'node:path'

import type { Rollup } from 'vite'

import { SANDBOX_ROOT_ELEMENT_ID, SANDBOX_THEME_ELEMENT_ID } from '../core'

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function relativeAssetHref(htmlFileName: string, assetFileName: string): string {
  const htmlDir = path.posix.dirname(htmlFileName)
  const rel = path.posix.relative(htmlDir === '.' ? '' : htmlDir, assetFileName)
  return rel.startsWith('.') ? rel : `./${rel}`
}

export function renderSandboxHtml(
  bodyScript: string,
  options: {
    readonly title: string
    readonly lang: string
    readonly head?: string
    readonly cssUrls?: readonly string[]
  }
): string {
  const headParts: string[] = []
  for (const href of options.cssUrls ?? []) {
    headParts.push(`    <link rel="stylesheet" href="${escapeHtml(href)}" />`)
  }
  if (options.head?.trim()) {
    headParts.push(options.head.trimEnd())
  }
  const extraHead = headParts.length > 0 ? `${headParts.join('\n')}\n` : ''
  return `<!doctype html>
<html lang="${escapeHtml(options.lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(options.title)}</title>
${extraHead}  </head>
  <body>
    <web-ui-theme id="${SANDBOX_THEME_ELEMENT_ID}" appearance="light" motion="system" no-reveal>
      <div id="${SANDBOX_ROOT_ELEMENT_ID}"></div>
    </web-ui-theme>
    <script>
      ;(() => {
        const theme = new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light'
        document.documentElement.dataset.theme = theme
        const el = document.getElementById('${SANDBOX_THEME_ELEMENT_ID}')
        if (el) el.setAttribute('appearance', theme)
      })()
    </script>
${bodyScript}
  </body>
</html>
`
}

export function collectImportedCss(chunk: Rollup.OutputChunk, bundle: Rollup.OutputBundle): string[] {
  const css = new Set<string>()
  const visited = new Set<string>()

  const visit = (current: Rollup.OutputChunk): void => {
    if (visited.has(current.fileName)) return
    visited.add(current.fileName)

    const meta = (current as Rollup.OutputChunk & { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata
    if (meta?.importedCss) {
      for (const file of meta.importedCss) css.add(file)
    }

    for (const dep of current.imports) {
      const next = bundle[dep]
      if (next && next.type === 'chunk') visit(next)
    }
  }

  visit(chunk)
  return [...css]
}
