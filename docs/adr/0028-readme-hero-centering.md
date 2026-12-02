# ADR-0028: README 顶部 hero 只在 GitHub 渲染面居中

- **Date**: 2026-12-02
- **Status**: 已接受

## 背景

README 在本仓有两个渲染面：

- GitHub 直接按「原始 HTML + markdown」渲染。antd 等仓库用 `<div align="center">` 包住 logo、徽章和简短描述，开标签后与闭标签前留空行，让内部 markdown 继续解析，从而得到居中的 hero。这种写法依赖 GitHub 对 HTML block 的原样保留，且不要求同一份文件再进入结构化引擎，因此可以直接使用 raw `<h1 align="center">`。
- demo 文档站经 `@greypan/md-to-meta` 把 markdown 投影成 meta 节点，宿主逐节点渲染（见 [ADR-0019](./0019-md-to-meta.md)）。[react-web-ui-demo](../../apps/react-web-ui-demo/vite.config.ts) 与 [vue-web-ui-demo](../../apps/vue-web-ui-demo/vite.config.ts) 消费 `packages/web-ui/README*.md`；[dev-kit-demo](../../apps/dev-kit-demo/vite.config.ts) 消费 `packages/js-kit`、`packages/browser-kit`、`packages/deps-reload`、`packages/unplugin-web-components` 的 `README*.md`。

因此包 README 同时是 GitHub 页面与 demo 语料，写法必须同时成立；根目录与三个 demo 自己的 README 不在任何 `md-to-meta` input 中，只有 GitHub 一个渲染面。

## 决策

- 根目录 `README.md`、`README.CN.md` 与 `apps/react-web-ui-demo`、`apps/vue-web-ui-demo`、`apps/dev-kit-demo` 各自的中英文 README，共 8 份，只用 `<div align="center">` 包顶部 hero（标题、徽章、简短描述、语言切换、预览图、Live Demo）；开标签后、闭标签前必须留空行，正文从闭标签后开始，不包裹整篇。
- hero 内保留 markdown 的 `#` 标题，不改成 raw `<h1 align="center">`。GitHub 的标题锚点与层级由 markdown 标题提供；同一份文件将来若被 `md-to-meta` 消费，标题仍投影为 heading 节点并保留 `section-N` 锚点。
- `packages/web-ui`、`packages/js-kit`、`packages/browser-kit`、`packages/deps-reload`、`packages/unplugin-web-components` 的 README 保持左对齐，不加居中包裹。

## 后果

- 8 份 README 在 GitHub 上的 hero 与 antd 的居中效果一致；三端 demo 构建与文档页不受影响，因为这些文件不在 `md-to-meta` 的 input 中。
- 包 README 的居中包裹即使被写出也不会生效：`parseMarkdown` 把 HTML block 投影成独立节点，开、闭 `<div>` 各自成为一条 `label: 'p'` 的节点，宿主逐节点写 `innerHTML`，无法跨兄弟节点包裹，结果是 hero 保持左对齐并多出两个空段落。
- raw 标题与 raw 图片在投影里都会落成 `p` 的 `content` 字符串：`<h1 align="center">` 失去 heading 节点与 `section-N` 锚点，`<img>` 失去结构化的 `img` 节点，宿主无从按 `src` 替换路径或挂组件。
- 这条决策只约束 GitHub 表现层，不引入新的生成物或门禁；`check-md-to-meta-artifacts` 保持通过。

## 替代方案

- **rehype-raw + DOM 模型 + 白名单**：让 `md-to-meta` 保留 raw HTML 结构，由宿主按 DOM 渲染。引擎要承担 HTML 解析、白名单与 XSS 边界，meta 从可序列化结构变成 DOM 树，违背 ADR-0019 的「结构投影」定位，白名单也会随语料漂移。
- **整个 hero 用纯 HTML**：GitHub 可正常居中，但进入 `md-to-meta` 后整块变成 `p` 字符串，标题锚点与图片节点同时丢失。
- **宿主 CSS 居中**：在 demo 文档页用 CSS 把首个标题与首段居中。只影响站点，不影响 GitHub README 这个主要展示面，而且会作用于所有被消费的文档，无法按 README 选择。
- **给包 README 也加居中包裹**：五个包的 README 都是 `md-to-meta` 输入，包裹不生效还会增加空节点，得不到居中效果。

## 参考

- [ADR-0019: md-to-meta](./0019-md-to-meta.md)
- [md-to-meta markdown 解析](../../packages/md-to-meta/src/markdown.ts)
