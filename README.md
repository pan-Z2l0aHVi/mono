<div align="center">

<img src="./docs/design/mono-banner.png" alt="Mono: All-in-One Monorepo" width="640" />

# Mono

[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/deploy-pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/pan-Z2l0aHVi/mono)

> All-in-One Monorepo for Design, Dev Toolkits, Apps & Services

English | [简体中文](./README.CN.md)

</div>

This repository contains npm packages, workspace tooling, and integration apps. It is set up to work with agent tools such as Claude, Codex, Pi, and OpenCode. Pick a package and read its README for installation, usage, and API.

## Published packages

| Package                                                                              | npm                                                                                                                                       | What it gives you                                                                                                   | Online docs                                                                                                               |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [`@greypan/web-ui`](./packages/web-ui/README.md)                                     | [![npm](https://img.shields.io/npm/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)                                     | Lit 3 cross-framework Web Components, theme tokens, icons, and React/Vue types.                                     | [Vue demo](https://greypan.com/mono/vue-web-ui-demo/home) · [React demo](https://greypan.com/mono/react-web-ui-demo/home) |
| [`@greypan/icons`](./packages/icons/README.md)                                       | [![npm](https://img.shields.io/npm/v/@greypan/icons)](https://www.npmjs.com/package/@greypan/icons)                                       | Tree-shakeable Iconify icon data modules with per-set subpath exports for `<web-ui-icon>`.                          | [README](./packages/icons/README.md)                                                                                      |
| [`@greypan/unplugin-web-components`](./packages/unplugin-web-components/README.md)   | [![npm](https://img.shields.io/npm/v/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)   | Vite and Webpack plugin that auto-imports Web Components when their tags appear.                                    | [Docs](https://greypan.com/mono/dev-kit-demo/unplugin-web-components/getting-started)                                     |
| [`@greypan/deps-reload`](./packages/deps-reload/README.md)                           | [![npm](https://img.shields.io/npm/v/@greypan/deps-reload)](https://www.npmjs.com/package/@greypan/deps-reload)                           | Vite and Webpack dev-server plugin that reloads when a local dependency build changes.                              | [Docs](https://greypan.com/mono/dev-kit-demo/deps-reload/getting-started)                                                 |
| [`@greypan/js-kit`](./packages/js-kit/README.md)                                     | [![npm](https://img.shields.io/npm/v/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)                                     | Framework-free TypeScript utilities and composable plugin builder. No DOM dependency.                               | [Docs & demos](https://greypan.com/mono/dev-kit-demo/js-kit/getting-started)                                              |
| [`@greypan/browser-kit`](./packages/browser-kit/README.md)                           | [![npm](https://img.shields.io/npm/v/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)                           | Browser storage, telemetry tracking, environment detection, files, clipboard, and history helpers.                  | [Docs & demos](https://greypan.com/mono/dev-kit-demo/browser-kit/getting-started)                                         |
| [`@greypan/codeblock-sandbox`](./packages/codeblock-sandbox/README.md)               | [![npm](https://img.shields.io/npm/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)               | Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin.                                        | [Docs](https://greypan.com/mono/dev-kit-demo/codeblock-sandbox/getting-started)                                           |
| [`@greypan/interweave-extension-sdk`](./packages/interweave-extension-sdk/README.md) | [![npm](https://img.shields.io/npm/v/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk) | TypeScript SDK, host contracts, theme CSS tokens, and shared importmap runtime constants for Interweave extensions. | [Interweave](https://greypan.com/mono/official-website/interweave)                                                        |

## Workspace packages

These packages stay inside the repository. Add them to a workspace app with the `workspace:*` protocol.

| Package                                                                    | What it gives you                                                                                               |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [`@greypan/app-scrollbars`](./packages/app-scrollbars/README.md)           | Shared overlay scrollbar options for the workspace apps.                                                        |
| [`@greypan/asset-cdn`](./packages/asset-cdn/README.md)                     | Shared asset CDN URL helpers, validation, and responsive tier selection for workspace apps.                     |
| [`@greypan/md-to-meta`](./packages/md-to-meta/README.md)                   | Markdown to structured meta module, plus one file per fenced code block.                                        |
| [`@greypan/tsconfig`](./packages/tsconfig/README.md)                       | Shared TypeScript configuration profiles.                                                                       |
| [`@greypan/wuchale-vue`](./packages/wuchale-vue/README.md)                 | Vue single-file component adapter for wuchale.                                                                  |
| [`@greypan/monorepo-kit`](./packages/monorepo-kit/README.md)               | Repository checks, policy helpers, and build coordination.                                                      |
| [`@greypan/pi-rex-orchestrator`](./packages/pi-rex-orchestrator/README.md) | Pi Rex operator and agent coordinator that controls Rex and dispatches, supervises, and verifies worker agents. |
| [`@greypan/doc-demo-kit`](./packages/doc-demo-kit/README.md)               | Shared documentation demo layer for the React and Vue demos.                                                    |
| [`@greypan/route-progress`](./packages/route-progress/README.md)           | Framework-agnostic route progress state machine.                                                                |

## Apps

These apps are not published to npm. They are integration apps and shippable end-user software: the official website and web demos deploy to GitHub Pages, Interweave ships installers through GitHub Releases, and the Go backend services publish container images via GHCR and GitHub Releases.

| App                                              | Stack                                                                               | Online                                                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`official-website`](./apps/official-website/)   | React 19, TanStack Router, Tailwind CSS (multi-product official website hub)        | [Interweave](https://greypan.com/mono/official-website/interweave)                                                      |
| [`interweave`](./apps/interweave/)               | Wails 3 desktop app with a Go backend and a Vue WebView frontend                    | [Website](https://greypan.com/mono/official-website/interweave) · [Web demo](https://greypan.com/mono/interweave-demo/) |
| [`interweave-demo`](./apps/interweave-demo/)     | Vue 3 standalone browser demo for Interweave (GitHub Pages & `<iframe>` embed)      | [Live demo](https://greypan.com/mono/interweave-demo/)                                                                  |
| [`react-web-ui-demo`](./apps/react-web-ui-demo/) | React 19, TanStack Router, TanStack Query, Tailwind CSS                             | [Live demo](https://greypan.com/mono/react-web-ui-demo/home)                                                            |
| [`vue-web-ui-demo`](./apps/vue-web-ui-demo/)     | Vue 3, Vue Router, Pinia, TanStack Query, Tailwind CSS                              | [Live demo](https://greypan.com/mono/vue-web-ui-demo/home)                                                              |
| [`dev-kit-demo`](./apps/dev-kit-demo/)           | Vue 3, Vue Router, Tailwind CSS (docs and playground for non-UI published packages) | [Live demo](https://greypan.com/mono/dev-kit-demo/home)                                                                 |
| [`user-server`](./apps/user-server/)             | Go, Gin HTTP, gRPC, PostgreSQL user and authentication service                      | —                                                                                                                       |
| [`analytics-server`](./apps/analytics-server/)   | Go, Gin HTTP, PostgreSQL product analytics ingest and rollup service                | —                                                                                                                       |

## Development

The repository uses Node.js 24.18 or newer and pnpm 12.4 or newer. See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, build, and test commands, and [ARCHITECTURE.md](./ARCHITECTURE.md) for the repository layout.
