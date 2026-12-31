# @greypan/interweave-ext-code-editor

Interweave 内置 CodeMirror 6 代码编辑器扩展（`manifest.id`: `builtin.code-editor`），作为独立 pnpm workspace 包构建与发布。

## 特性

- 完整覆盖宿主 `CODE_EXTENSIONS` 的 43 个代码与配置后缀
- 按语言模块动态 `import()` 懒加载与独立分包，避免首屏加载全量语法解析器
- 适配宿主 `ExtensionHost.ui.theme` 明暗主题与语义 CSS 变量，无宿主私有 CSS 耦合
- 长行自动软换行，不产生横向滚动条
- 缩进参考线与当前缩进块高亮，颜色跟随宿主明暗主题与 accent token
  - 参考线按 CodeMirror 默认 `indentUnit`（2 空格）绘制网格；4 空格或 tab 缩进文件沿用插件默认网格，不改变编辑器既有缩进行为
- 自动保存（防抖）、SHA-256 乐观锁冲突检测与重载 banner、只读抢救态、IME 组合输入安全
- 撤销 / 重做 / 撤销改动、保存状态指示与错误重试、`flush()` 导出
