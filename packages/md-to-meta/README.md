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
import { mdToMetaTheme, mdToMeta } from '@greypan/md-to-meta'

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

## Runtime contract

Browser code and tests that only read generated output should import from `@greypan/md-to-meta/contract` instead of the root entry. This subpath has zero runtime dependencies (it does not pull in `shiki` or `tinyglobby`) and exports:

- Class constants: `MDM_CODE_CLASS`, `MDM_HEADING_CLASS`, `MDM_MARKDOWN_CLASS`, `MDM_MARKDOWN_SECONDARY_CLASS`, `LINE_NUMBER_CLASS`, `LINE_CLASS`
- Helpers: `visibleText(html)` and `lineCountOf(html)`

## Browser runtime

To parse markdown or highlight code in the browser (not just read generated output), import from `@greypan/md-to-meta/runtime`:

- `parseMarkdown(source, file, options)`: the same parser as the generation path; `options.hash` injects the content-addressing hash (default: a built-in pure-JS 48-bit hash, browser-safe), and `options.highlight` injects the highlighter (default: `highlightRuntime`, which falls back to plain text on unsupported languages; `./generate` explicitly injects the full generation `highlight`, which throws `DocError` on failure).
- `highlightRuntime(code, lang, options)`: the same dual-theme + line-number pipeline as generation, with the failure strategy switched to falling back to plain text; `options.allowedLangs` constrains highlighting to the host's declared language set.
- Contract constants and helpers (same as `./contract`).

This subpath's in-package module graph never touches `node:` builtins; for theme CSS, use the root entry's `mdToMetaTheme({ darkSelector })` to serve `virtual:mdm-theme.css`, materialized at build time.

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
