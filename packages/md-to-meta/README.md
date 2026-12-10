# @greypan/md-to-meta

> Turn Markdown files into a structured meta module and one file per fenced code block.

English | [简体中文](./README.CN.md)

## Internal use

This is a private workspace package. Add it to a workspace package with the `workspace:*` protocol.

## Output

For each Markdown file, the generator writes:

- `<basename>.meta.js`, the document as an array of nodes.
- `<basename>.meta.d.ts`, the type declaration for that module.
- `codeblock/<hash>.<ext>`, one file per fenced code block. The extension is the fence language, or `.txt` when the fence has no language.

Markdown typography and syntax highlighting styles (`.mdm-*`) are served via the `virtual:mdm-theme.css` virtual module from `mdToMetaTheme`, rather than written to disk in each output directory.

The generator handles Markdown structure and code fences only. Locales, frameworks, example sections, API tables, and appearance selectors belong to the host app.

## Setup

```ts
// vite.config.ts
import { mdToMetaTheme, mdToMeta } from '@greypan/md-to-meta/vite'

export default {
  plugins: [
    mdToMetaTheme({ darkSelector: 'html.dark' }),
    mdToMeta({
      input: ['./docs/*.md', './CHANGELOG.md'],
      output: './src/generated',
      codeblock: {
        moduleLangs: ['tsx']
      }
    })
  ]
}
```

Then import `virtual:mdm-theme.css` once in your app entry.

Paths resolve against the Vite root. `mdToMeta()` accepts either a single options object or an array of options objects (with distinct `output` directories) so one plugin instance handles multiple outputs with a single watcher. During dev and build the plugin writes the artifacts. Under Vitest it only checks that the artifacts are current and writes nothing.

## Options

| Option                  | Type                 | Default | Description                                                                                                       |
| ----------------------- | -------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `input`                 | `string \| string[]` | -       | File paths or globs, resolved against the Vite root. Only `.md` files are accepted.                               |
| `output`                | `string`             | -       | Artifact directory, resolved against the Vite root.                                                               |
| `codeblock.moduleLangs` | `string[]`           | `[]`    | Fence languages that emit a `load: () => import(...)` thunk for host module loading. Does not affect file output. |
| `codeblock.derive`      | `FenceDeriveFn`      | -       | Optional hook to emit extra highlighted-only derived fences (not written to disk).                                |

Each matched document produces artifacts named after its filename. Two sources with the same basename in one output cause an error. Rename the file or narrow `input`.

## Meta module

```js
// button.CN.meta.js
const meta = [
  { label: 'h1', id: 'section-1', content: 'Button' },
  { label: 'p', content: 'Supports <strong>variants</strong> and links' },
  { label: 'ul', children: [{ label: 'li', content: 'One item' }] },
  { label: 'table', children: [{ label: 'tr', children: [{ label: 'th', content: 'Prop' }] }] },
  { label: 'hr' },
  { label: 'img', src: '...', alt: '...', href: '...' },
  {
    label: 'codeblock',
    lang: 'tsx',
    path: './codeblock/<hash>.tsx',
    content: '<pre class="shiki mdm-code"><code>...</code></pre>',
    load: () => import('./codeblock/<hash>.tsx')
  }
]
export default meta
```

- `label` is an HTML tag name. The only exception is `codeblock`.
- Inline formatting is already rendered as HTML in `content`.
- `children` carries structural nesting for lists, tables, and blockquotes.
- A Markdown image wrapped in a link keeps its `img` node; the link target is stored in `href`.
- Heading ids are `section-<n>` in document order.
- `load` is a dynamic import, so the bundler can split it into its own chunk. It exists only when `lang` is listed in `codeblock.moduleLangs`.
- Identical code blocks share one file.

## Runtime contract & subpaths

The root entry `@greypan/md-to-meta` exports cross-environment types only (including `MetaNode`); runtime and tooling capabilities are split by surface:

- `@greypan/md-to-meta/contract`: zero runtime dependencies; exports class constants (`MDM_CODE_CLASS`, `MDM_HEADING_CLASS`, `MDM_MARKDOWN_CLASS`, `MDM_MARKDOWN_SECONDARY_CLASS`, `MDM_TABLE_WRAP_CLASS`, `LINE_NUMBER_CLASS`, `LINE_CLASS`), helpers (`visibleText(html)`, `lineCountOf(html)`), and `DocError`/`fail`.
- `@greypan/md-to-meta/scrollable-table`: zero third-party dependency browser DOM helper (`bindScrollableWrap`, `syncScrollableTabIndex`) that toggles `tabindex` and region semantics on `.mdm-table-wrap` overflow.
- `@greypan/md-to-meta/browser`: browser runtime for live markdown parsing and syntax highlighting (powered by `shiki/core` + JS regex engine; never touches `node:`, full `shiki`, or Oniguruma WASM); exports `parseMarkdown` (defaults to `highlightRuntime`), `highlightRuntime`, `RUNTIME_LANG_IDS`, and contract symbols.
- `@greypan/md-to-meta/node`: Node generation orchestration (`generate` injects full `highlight` and sha256, `resolveGenerateOptionsList`, `sha256Prefix12`), meta serialization (`renderMetaModule`, `renderMetaTypes`), theme CSS (`renderCss`), disk emit/check (`writeArtifacts`, `checkArtifacts`, `writeIfChanged`), and `runCli`.
- `@greypan/md-to-meta/vite`: Vite plugins `mdToMeta` and `mdToMetaTheme` (`virtual:mdm-theme.css`).

## CLI

The package exposes a `md-to-meta` binary for headless verification and regeneration in CI:

```bash
md-to-meta check <app-dir>...
md-to-meta write <app-dir>...
```

Each `<app-dir>/vite.config.ts` must export `mdToMetaOptions` (a single options object or an array of options objects). `check` verifies freshness without writing; `write` regenerates the artifacts on disk.

## Generated files

Commit the generated files. The host app owns `output/**`. The generator writes the meta modules, the declarations, and the `codeblock` directory on each run.

Do not edit generated files by hand. Edit the Markdown and let the plugin regenerate them.
