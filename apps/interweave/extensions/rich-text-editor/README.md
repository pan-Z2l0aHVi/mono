# @greypan/interweave-ext-rich-text-editor

Interweave 内置 Lexical Core 富文本编辑器扩展（`manifest.id`: `builtin.rich-text-editor`），作为独立 pnpm workspace 包构建与发布。

## 特性

- 基于框架无关的 Lexical Core 0.54.0（不依赖 React），适配 Vue 3 SFC 与 `<web-ui-theme>` ShadowRoot。
- 无常驻顶栏的块级悬浮编辑体验：块左侧悬浮手柄（`+` 插入 / `⋮⋮` 拖拽重排与块操作菜单）、选区悬浮格式工具栏、`/` 斜杠命令菜单与轻量悬浮状态胶囊。
- 标准 GFM 富文本集：标题、行内格式、有序/无序/任务列表、引用、代码块、分割线、链接、表格与 Markdown 快捷输入。
- 通用自定义 Web Component 块（`WebComponentNode` + `WebComponentRegistry`），支持自定义 HTML 标签 Markdown 往返序列化、安全校验与内置 `<iw-callout>` 组件。
- 仅支持 `.md` 文件；加载期保真探测未建模语法并自动进入只读保护态，防止静默覆盖丢数据。
