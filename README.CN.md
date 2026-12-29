<div align="center">

<img src="./docs/design/mono-banner.png" alt="Mono: All-in-One Monorepo" width="640" />

# Mono

[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/deploy-pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/pan-Z2l0aHVi/mono)

> 集设计、开发工具、应用与服务于一体的 All-in-One Monorepo

[English](./README.md) | 简体中文

</div>

本仓库包含 npm 包、workspace 工具和集成应用，可直接配合 Claude、Codex、Pi、OpenCode 等 agent 工具使用。按需选择包，再阅读对应 README 了解安装、用法与 API。

## 发布到 npm 的包

| 包名                                                                                    | npm                                                                                                                                       | 提供什么                                                                                     | 在线文档                                                                                                                  |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [`@greypan/web-ui`](./packages/web-ui/README.CN.md)                                     | [![npm](https://img.shields.io/npm/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)                                     | 基于 Lit 3 的跨框架 Web Components、主题 token、图标与 React/Vue 类型。                      | [Vue demo](https://greypan.com/mono/vue-web-ui-demo/home) · [React demo](https://greypan.com/mono/react-web-ui-demo/home) |
| [`@greypan/icons`](./packages/icons/README.CN.md)                                       | [![npm](https://img.shields.io/npm/v/@greypan/icons)](https://www.npmjs.com/package/@greypan/icons)                                       | 面向 `<web-ui-icon>` 的按需 Tree Shaking Iconify 图标数据模块，支持按图标集子路径导出。      | [README](./packages/icons/README.CN.md)                                                                                   |
| [`@greypan/unplugin-web-components`](./packages/unplugin-web-components/README.CN.md)   | [![npm](https://img.shields.io/npm/v/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)   | 在标签出现时自动导入 Web Components 的 Vite/Webpack 插件。                                   | [在线文档](https://greypan.com/mono/dev-kit-demo/unplugin-web-components/getting-started)                                 |
| [`@greypan/deps-reload`](./packages/deps-reload/README.CN.md)                           | [![npm](https://img.shields.io/npm/v/@greypan/deps-reload)](https://www.npmjs.com/package/@greypan/deps-reload)                           | 本地依赖构建产物变化时自动刷新页面的 Vite/Webpack 插件。                                     | [在线文档](https://greypan.com/mono/dev-kit-demo/deps-reload/getting-started)                                             |
| [`@greypan/js-kit`](./packages/js-kit/README.CN.md)                                     | [![npm](https://img.shields.io/npm/v/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)                                     | 框架无关的 TypeScript 工具函数与可组合插件构建器，不依赖 DOM。                               | [文档与示例](https://greypan.com/mono/dev-kit-demo/js-kit/getting-started)                                                |
| [`@greypan/browser-kit`](./packages/browser-kit/README.CN.md)                           | [![npm](https://img.shields.io/npm/v/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)                           | 浏览器存储、埋点上报、环境检测、文件、剪贴板与历史记录工具。                                 | [文档与示例](https://greypan.com/mono/dev-kit-demo/browser-kit/getting-started)                                           |
| [`@greypan/codeblock-sandbox`](./packages/codeblock-sandbox/README.CN.md)               | [![npm](https://img.shields.io/npm/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)               | 框架无关同源 iframe 代码块沙箱 SDK 与 Vite 插件。                                            | [在线文档](https://greypan.com/mono/dev-kit-demo/codeblock-sandbox/getting-started)                                       |
| [`@greypan/interweave-extension-sdk`](./packages/interweave-extension-sdk/README.CN.md) | [![npm](https://img.shields.io/npm/v/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk) | Interweave 扩展开发的 TypeScript SDK、宿主契约、主题 CSS token 与 importmap 共享运行时常量。 | [Interweave](https://greypan.com/mono/official-website/interweave)                                                        |

## Workspace 内部包

这些包只在仓库内部使用。在 workspace 应用中通过 `workspace:*` 协议添加依赖。

| 包名                                                                       | 提供什么                                                                   |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [`@greypan/app-scrollbars`](./packages/app-scrollbars/README.CN.md)        | workspace 应用共用的覆盖式滚动条配置。                                     |
| [`@greypan/asset-cdn`](./packages/asset-cdn/README.md)                     | workspace 应用共用的资产 CDN URL 拼装、校验与响应式分桶选档工具。          |
| [`@greypan/md-to-meta`](./packages/md-to-meta/README.CN.md)                | 把 Markdown 转成结构化 meta 模块，并为每个代码围栏生成一个文件。           |
| [`@greypan/tsconfig`](./packages/tsconfig/README.CN.md)                    | 共享 TypeScript 配置。                                                     |
| [`@greypan/wuchale-vue`](./packages/wuchale-vue/README.md)                 | wuchale 的 Vue 单文件组件适配器。                                          |
| [`@greypan/monorepo-kit`](./packages/monorepo-kit/README.md)               | 仓库检查、策略辅助与构建编排。                                             |
| [`@greypan/pi-rex-orchestrator`](./packages/pi-rex-orchestrator/README.md) | Rex 操作者与 agent 协调者：直接控制 Rex，并派发、监督与验收 worker agent。 |
| [`@greypan/doc-demo-kit`](./packages/doc-demo-kit/README.md)               | React 与 Vue 文档 demo 共用的文档示例层。                                  |
| [`@greypan/route-progress`](./packages/route-progress/README.md)           | 框架无关的路由跳转进度状态机。                                             |

## 应用

这些应用不发布到 npm。它们是集成示例和可分发的终端软件：官网与 Web demo 部署到 GitHub Pages，Interweave 通过 GitHub Releases 发布安装包，Go 后端服务通过 GHCR 与 GitHub Releases 分发容器镜像。

| 应用                                                         | 技术栈                                                            | 在线访问                                                                                                             |
| ------------------------------------------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`official-website`](./apps/official-website/README.md)      | React 19、TanStack Router、Tailwind CSS（多产品官网宿主）         | [Interweave 官网](https://greypan.com/mono/official-website/interweave)                                              |
| [`interweave`](./apps/interweave/README.md)                  | Wails 3 桌面应用，Go 后端与 Vue WebView 前端                      | [官网](https://greypan.com/mono/official-website/interweave) · [在线演示](https://greypan.com/mono/interweave-demo/) |
| [`interweave-demo`](./apps/interweave-demo/README.md)        | Vue 3 独立浏览器交互演示（GitHub Pages 与 `<iframe>` 嵌入）       | [在线演示](https://greypan.com/mono/interweave-demo/)                                                                |
| [`react-web-ui-demo`](./apps/react-web-ui-demo/README.CN.md) | React 19、TanStack Router、TanStack Query、Tailwind CSS           | [在线演示](https://greypan.com/mono/react-web-ui-demo/home)                                                          |
| [`vue-web-ui-demo`](./apps/vue-web-ui-demo/README.CN.md)     | Vue 3、Vue Router、Pinia、TanStack Query、Tailwind CSS            | [在线演示](https://greypan.com/mono/vue-web-ui-demo/home)                                                            |
| [`dev-kit-demo`](./apps/dev-kit-demo/README.CN.md)           | Vue 3、Vue Router、Tailwind CSS（非 UI 公开包的文档与交互示例站） | [在线演示](https://greypan.com/mono/dev-kit-demo/home)                                                               |
| [`user-server`](./apps/user-server/README.md)                | Go、Gin HTTP、gRPC、PostgreSQL 用户与认证中心服务                 | —                                                                                                                    |
| [`analytics-server`](./apps/analytics-server/README.md)      | Go、Gin HTTP、PostgreSQL 产品分析采集与聚合服务                   | —                                                                                                                    |

## 开发

仓库要求 Node.js 24.18 或更高版本，以及 pnpm 12.4 或更高版本。环境准备、构建与测试命令见 [CONTRIBUTING.md](./CONTRIBUTING.md)，目录结构见 [ARCHITECTURE.md](./ARCHITECTURE.md)。
