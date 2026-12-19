<div align="center">

# Mono

[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/deploy-pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/pan-Z2l0aHVi/mono)

> An open, cross-platform, cross-stack, cross-agent monorepo engineering project for code, design resources, and docs.

English | [简体中文](./README.CN.md)

</div>

This repository contains npm packages, workspace tooling, and integration apps. It is set up to work with agent tools such as Claude, Codex, Pi, and OpenCode. Pick a package and read its README for installation, usage, and API.

## Published packages

| Package                                                                            | What it gives you                                                                        | Online docs                                                                                                                                     |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@greypan/js-kit`](./packages/js-kit/README.md)                                   | JavaScript utilities and composable plugins. No DOM dependency.                          | [Docs & demos](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/js-kit/getting-started)                                                         |
| [`@greypan/browser-kit`](./packages/browser-kit/README.md)                         | Browser storage, tracking, environment detection, files, clipboard, and history helpers. | [Docs & demos](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/browser-kit/getting-started)                                                    |
| [`@greypan/web-ui`](./packages/web-ui/README.md)                                   | Lit web components, theme tokens, icons, and React/Vue types.                            | [Vue demo](https://pan-z2l0ahvi.github.io/mono/vue-web-ui-demo/home) · [React demo](https://pan-z2l0ahvi.github.io/mono/react-web-ui-demo/home) |
| [`@greypan/unplugin-web-components`](./packages/unplugin-web-components/README.md) | Vite and Webpack plugin that imports web components when their tags appear.              | [Docs](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/unplugin-web-components/getting-started)                                                |
| [`@greypan/deps-reload`](./packages/deps-reload/README.md)                         | Vite and Webpack plugin that reloads the page when a dependency build changes.           | [Docs](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/deps-reload/getting-started)                                                            |
| [`@greypan/codeblock-sandbox`](./packages/codeblock-sandbox/README.md)             | Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin.             | [Docs](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/codeblock-sandbox/getting-started)                                                      |

## Workspace packages

These packages stay inside the repository. Add them to a workspace app with the `workspace:*` protocol.

| Package                                                                    | What it gives you                                                                                               |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [`@greypan/app-scrollbars`](./packages/app-scrollbars/README.md)           | Shared overlay scrollbar options for the workspace apps.                                                        |
| [`@greypan/md-to-meta`](./packages/md-to-meta/README.md)                   | Markdown to structured meta module, plus one file per fenced code block.                                        |
| [`@greypan/tsconfig`](./packages/tsconfig/README.md)                       | Shared TypeScript configuration profiles.                                                                       |
| [`@greypan/wuchale-vue`](./packages/wuchale-vue/README.md)                 | Vue single-file component adapter for wuchale.                                                                  |
| [`@greypan/monorepo-kit`](./packages/monorepo-kit/README.md)               | Repository checks, policy helpers, and build coordination.                                                      |
| [`@greypan/pi-rex-orchestrator`](./packages/pi-rex-orchestrator/README.md) | Pi Rex operator and agent coordinator that controls Rex and dispatches, supervises, and verifies worker agents. |
| [`@greypan/doc-demo-kit`](./packages/doc-demo-kit/README.md)               | Shared documentation demo layer for the React and Vue demos.                                                    |
| [`@greypan/route-progress`](./packages/route-progress/README.md)           | Framework-agnostic route progress bar and delayed visibility state machine.                                     |

## Apps

These apps are not published to npm. They are integration surfaces and shippable end-user software: the official website and web demos deploy to GitHub Pages, Interweave ships installers through GitHub Releases, and the Go backend services publish container images via GHCR and GitHub Releases.

| App                                              | Stack                                                                               | Online                                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [`official-website`](./apps/official-website/)   | React 19, TanStack Router, Tailwind CSS (multi-product official website hub)        | [Interweave](https://pan-z2l0ahvi.github.io/mono/official-website/interweave)                                                                 |
| [`interweave`](./apps/interweave/)               | Wails 3 desktop app with a Go backend and a Vue WebView frontend                    | [Website](https://pan-z2l0ahvi.github.io/mono/official-website/interweave) · [Web demo](https://pan-z2l0ahvi.github.io/mono/interweave-demo/) |
| [`interweave-demo`](./apps/interweave-demo/)     | Vue 3 standalone browser demo for Interweave (GitHub Pages & `<iframe>` embed)      | [Live demo](https://pan-z2l0ahvi.github.io/mono/interweave-demo/)                                                                             |
| [`react-web-ui-demo`](./apps/react-web-ui-demo/) | React 19, TanStack Router, TanStack Query, Tailwind CSS                             | [Live demo](https://pan-z2l0ahvi.github.io/mono/react-web-ui-demo/home)                                                                       |
| [`vue-web-ui-demo`](./apps/vue-web-ui-demo/)     | Vue 3, Vue Router, Pinia, TanStack Query, Tailwind CSS                              | [Live demo](https://pan-z2l0ahvi.github.io/mono/vue-web-ui-demo/home)                                                                         |
| [`dev-kit-demo`](./apps/dev-kit-demo/)           | Vue 3, Vue Router, Tailwind CSS (docs and playground for non-UI published packages) | [Live demo](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/home)                                                                            |
| [`user-server`](./apps/user-server/)             | Go, Gin HTTP, gRPC, PostgreSQL user and authentication service                      | —                                                                                                                                             |
| [`analytics-server`](./apps/analytics-server/)   | Go, Gin HTTP, PostgreSQL product analytics ingest and rollup service                | —                                                                                                                                             |

## Development

The repository uses Node.js 24.18 or newer and pnpm 12.4 or newer. See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, build, and test commands, and [ARCHITECTURE.md](./ARCHITECTURE.md) for the repository layout.
