# ADR-0006: 通用 markdown 结构化引擎 md-to-meta

- **Date**: 2026-11-01
- **Status**: 已接受

## 背景

早期的示例文档引擎把 frontmatter、locale、flavor 与 demo manifest 等宿主业务契约写进引擎，导致语料变化或新增框架时引擎被迫同步修改。

## 决策

`@greypan/md-to-meta`（`private`）定位为**通用 Vite 插件**：只认 markdown 结构与围栏，业务契约全部回到宿主：

1. **meta 是结构投影，不是业务模型**：节点 `label` 直接使用 HTML 标签名（唯一例外是围栏的 `codeblock`），行内内容在解析期渲染成 HTML 放进 `content`，`children` 只承载结构嵌套。
2. **去业务契约**：移除 frontmatter、locale、flavor、API 表列名登记与 demo manifest；表格按原文行解析。
3. **thunk 代替 manifest**：围栏一律落盘，命中 `exec` 的语言在 meta 中生成静态可分析的 `load: () => import('./codeblock/<hash>.<ext>')` 以便 Rollup 按需切 chunk。同时提供单节点无前瞻可选钩子 `derive`（仅由宿主注入转换函数、引擎只负责复用 shiki 高亮并标注 `derived: true`，不落盘文件、不继承 `meta`/`path`/`load`）。
4. **配套入口与 HTML block 投影边界**：采用单 output（内容寻址 + `.mdm-*` 主题 CSS），暴露 `.`、`./contract`、`./scrollable-table`、浏览器侧 `./browser`（纯解析/高亮回退，不带 Node 依赖）以及 `./node`、`./vite`。由于 `parseMarkdown` 将 HTML block 投影为独立 `p` 节点且宿主逐节点写 `innerHTML`，无法跨兄弟节点包裹，因此被 `md-to-meta` 消费的包 README 禁用 `<div align="center">` 及 raw `<h1>`/`<img>`（否则丢失 heading 锚点与结构化 `img` 节点）；仅在 GitHub 渲染的根与 demo README 不受此限。Markdown 单图段落被链接包裹时仍投影为结构化 `img` 节点，链接写入 `href`，宿主渲染为可点击图片；因此 `[![alt](src)](href)` 可用，raw `<img>` 仍禁用。

## 后果

- 引擎不含宿主名字、路径或业务规则；新增语言或文档站形态无需改引擎。
- 每个围栏代码文件落盘保证代码与页面同源。
