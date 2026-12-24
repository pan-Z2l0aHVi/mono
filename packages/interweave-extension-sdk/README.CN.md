# @greypan/interweave-extension-sdk

[English](./README.md)

面向 Interweave 扩展开发的 TypeScript 契约、主题 CSS 变量令牌与宿主共享运行时常量包。

## 核心能力

- **不限制框架与能力范围**：既可直接通过 `peerDependencies` 复用宿主框架（例如 Vue 宿主下直接 `export default` Vue 组件），也可导出具名 `mount(container, host)` 接入 React、Preact、Svelte、Web Components 或原生 JS。
- **宿主主题与布局令牌**：`EXTENSION_THEME_TOKENS` 暴露 `--wui-color-*` 与 `--interweave-divider` 等 CSS 变量，自动响应宿主浅/深色与强调色设置。
- **宿主共享运行时白名单**：`HOST_SHARED_RUNTIME_MODULES` 列出宿主 `<script type="importmap">` 提供的共享模块（`vue`、`@greypan/web-ui`、`@greypan/web-ui/icons`、`@greypan/interweave-extension-sdk`）。扩展构建时可将其设为 `external`，白名单外的第三方依赖由扩展自行打包。
- **文本大小上限常量**：`MAX_TEXT_FILE_BYTES`（`512 * 1024`）与 Go 宿主 `MaxTextFileBytes` 保持一致。

## 样式隔离约定

样式隔离完全由扩展自行决定（如 Web Component 的 Shadow DOM、Vue `<style scoped>`、CSS Modules、CSS-in-JS 或自定义命名空间），宿主不强制约束。
