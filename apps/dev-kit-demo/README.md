<div align="center">

# Dev Kit Demo

English | [简体中文](./README.CN.md)

Documentation and interactive playground for `@greypan/js-kit`, `@greypan/browser-kit`, `@greypan/codeblock-sandbox`, `@greypan/deps-reload`, and `@greypan/unplugin-web-components`.

[![Dev Kit Demo Preview](https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/markdown/Screenshot_JPG_localhost_2026-12-03_10-07-22.jpg)](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo)

**Live Demo:** [Dev Kit Demo](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo)

</div>

Public APIs and types are defined by the source code, docs, and tests in [`packages/js-kit`](../../packages/js-kit), [`packages/browser-kit`](../../packages/browser-kit), [`packages/codeblock-sandbox`](../../packages/codeblock-sandbox), [`packages/deps-reload`](../../packages/deps-reload), and [`packages/unplugin-web-components`](../../packages/unplugin-web-components); demo behavior does not replace the public contract.

## Run

Start the demo and its workspace dependencies from the repository root:

```bash
pnpm dev:dev-kit-demo
```

## Localization and Corpus

- Supports `zh-CN` and `en`, sharing `localStorage['locale']` with the `web-ui` demos.
- Shell copy is authored in Chinese inside `.vue` files and extracted into `src/locales/*.po` by `@greypan/wuchale-vue`.
- Module docs, changelogs, and READMEs come from `packages/js-kit`, `packages/browser-kit`, `packages/codeblock-sandbox`, `packages/deps-reload`, and `packages/unplugin-web-components`, generated into `src/generated/` (default empty `codeblock.moduleLangs`) by `@greypan/md-to-meta`—do not edit generated files by hand; in-site doc keys are namespaced by package.
- Interactive code examples marked with `sandbox` in Markdown fences run inside an isolated same-origin iframe via `@greypan/codeblock-sandbox`, sharing the exact same TypeScript source used for syntax highlighting and `check-codeblocks` typechecking.
