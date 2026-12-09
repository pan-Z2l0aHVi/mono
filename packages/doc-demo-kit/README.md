# @greypan/doc-demo-kit

> `dev-kit-demo`、`react-web-ui-demo` 与 `vue-web-ui-demo` 共享的文档示例层：按 `app-shell` / `locale` / `codeblock` / `nav` / `search` / `content` / `tilt` 七个通用运行时领域组织，将 `web-ui` 站点目录、构建期 TS→JS 转译、测试辅助与样式分离到独立子入口。

这是私有 workspace 包，不发布到 npm；在 workspace 应用中通过 `workspace:*` 协议引入。宿主应用只保留框架绑定（React hook / Vue composable）、视图组件与中文壳文案，跨端共享的状态机与纯逻辑统一收口在本包。

## 导出入口

| 入口                                        | 内容                                                                                                                                               |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@greypan/doc-demo-kit`                     | 通用文档站运行时：`app-shell` 状态、`locale` 状态机、通用 `nav` / `search`、`tilt` 卡片倾斜数学、`content` 加载/分组/链接改写与 `codeblock` 控制器 |
| `@greypan/doc-demo-kit/web-ui-catalog`      | `react-web-ui-demo` 与 `vue-web-ui-demo` 共享的组件目录、动态路由/子文档查表、旧链接重定向与全量搜索索引                                           |
| `@greypan/doc-demo-kit/ts-to-js`            | 构建期 TS→JS 源码转译器：`tsToJs`（Node 专属）                                                                                                     |
| `@greypan/doc-demo-kit/testing`             | 语料契约测试辅助：`runExampleDocsContractTests` 与 `runNavCorpusContractTests`（Node 专属）                                                        |
| `@greypan/doc-demo-kit/testing/viewport`    | 视口与布局测试辅助（browser mode）                                                                                                                 |
| `@greypan/doc-demo-kit/styles/markdown.css` | 共享文档版式样式（标题 permalink 标记与锚点留白）                                                                                                  |

源码运行时只从 `@greypan/md-to-meta/contract` 导入纯契约常量与文本辅助，不从 `@greypan/md-to-meta` 根入口引入生成期依赖。

## Tailwind 接入

Tailwind 的自动源检测止步于 workspace 边界。宿主应用若要让本包导出的样式类生效，需在自身 `global.css` 中使用 `@source` 显式登记本包 `src`。

## 验证

```bash
pnpm --filter @greypan/doc-demo-kit build
pnpm --filter @greypan/doc-demo-kit test
pnpm run check-generated-parity
```
