# @greypan/md-to-meta

> 把 Markdown 文件转成结构化 meta 模块，并为每个代码围栏生成一个文件。

[English](./README.md) | 简体中文

## 内部使用

这是私有 workspace 包。在 workspace 包中通过 `workspace:*` 协议添加依赖。

## 产物

每份 Markdown 文件会生成：

- `<basename>.meta.js`：文档的节点数组。
- `<basename>.meta.d.ts`：该模块的类型声明。
- `codeblock/<hash>.<ext>`：每个代码围栏一个文件。扩展名取围栏语言，没有语言时用 `.txt`。

`.mdm-*` 前缀下的 Markdown 排版与语法高亮样式由 `mdToMetaTheme` 经虚拟模块 `virtual:mdm-theme.css` 统一提供，不再向每个产物目录重复落盘 `theme.css`。

生成器只处理 Markdown 结构和代码围栏。语种、框架、示例小节、API 表与外观选择器由宿主应用负责。

## 配置

```ts
// vite.config.ts
import { mdToMetaTheme, mdToMeta } from '@greypan/md-to-meta/vite'

export default {
  plugins: [
    mdToMetaTheme({ darkSelector: 'html.dark' }),
    mdToMeta({
      input: ['./docs/*.md', './CHANGELOG.md'],
      output: './src/generated',
      codeblock: {
        moduleLangs: ['tsx']
      }
    })
  ]
}
```

并在应用入口导入一次 `import 'virtual:mdm-theme.css'`。

路径相对 Vite root 解析。`mdToMeta()` 支持传入单份配置对象或配置数组（各条目的 `output` 目录不得重复），单个插件实例即可共享一组 watcher 处理多份输出。dev 与 build 期间插件会写入产物。在 Vitest 下只检查产物是否为最新，不写盘。

## 参数

| 参数                    | 类型                 | 默认值 | 说明                                                                              |
| ----------------------- | -------------------- | ------ | --------------------------------------------------------------------------------- |
| `input`                 | `string \| string[]` | -      | 文件路径或 glob，相对 Vite root 解析。只接受 `.md` 文件。                         |
| `output`                | `string`             | -      | 产物目录，相对 Vite root 解析。                                                   |
| `codeblock.moduleLangs` | `string[]`           | `[]`   | 生成宿主动态导入 `load: () => import(...)` 的围栏语言白名单。不影响代码文件落盘。 |
| `codeblock.derive`      | `FenceDeriveFn`      | -      | 可选，单围栏衍生钩子（仅生成额外高亮节点，不落盘）。                              |

每份命中的文档按文件名生成产物。同一 output 中两个来源同名会报错。请重命名文件或收窄 `input`。

## meta 模块

```js
// button.CN.meta.js
const meta = [
  { label: 'h1', id: 'section-1', content: 'Button' },
  { label: 'p', content: '支持 <strong>形态</strong> 与链接' },
  { label: 'ul', children: [{ label: 'li', content: '条目' }] },
  { label: 'table', children: [{ label: 'tr', children: [{ label: 'th', content: '属性' }] }] },
  { label: 'hr' },
  { label: 'img', src: '...', alt: '...', href: '...' },
  {
    label: 'codeblock',
    lang: 'tsx',
    path: './codeblock/<hash>.tsx',
    content: '<pre class="shiki mdm-code"><code>...</code></pre>',
    load: () => import('./codeblock/<hash>.tsx')
  }
]
export default meta
```

- `label` 是 HTML 标签名，唯一例外是 `codeblock`。
- 行内格式已经渲染成 HTML，放在 `content` 中。
- `children` 承载列表、表格和引用块的结构嵌套。
- 被 Markdown 链接包裹的图片仍保留 `img` 节点，链接地址放在 `href`。
- 标题 id 按文档内顺序为 `section-<n>`。
- `load` 是动态 import，方便打包器单独切分。只有 `lang` 出现在 `codeblock.moduleLangs` 中时才存在。
- 相同内容的代码围栏共享一个文件。

## 运行时契约与子路径

根入口 `@greypan/md-to-meta` 仅导出跨环境纯类型（含 `MetaNode`）；按运行面提供以下子路径：

- `@greypan/md-to-meta/contract`：零运行时依赖，导出类名常量（`MDM_CODE_CLASS`、`MDM_HEADING_CLASS`、`MDM_MARKDOWN_CLASS`、`MDM_MARKDOWN_SECONDARY_CLASS`、`MDM_TABLE_WRAP_CLASS`、`LINE_NUMBER_CLASS`、`LINE_CLASS`）、文本辅助（`visibleText(html)`、`lineCountOf(html)`）与 `DocError`/`fail`。
- `@greypan/md-to-meta/scrollable-table`：零第三方依赖的浏览器 DOM 辅助（`bindScrollableWrap`、`syncScrollableTabIndex`），按 `.mdm-table-wrap` 横向溢出态同步 `tabindex` 与无障碍区域语义。
- `@greypan/md-to-meta/browser`：浏览器实时解析与高亮运行时（基于 `shiki/core` + 纯 JS 正则引擎，不触及 `node:`、全量 `shiki` 或 Oniguruma WASM），导出 `parseMarkdown`（默认走 `highlightRuntime`）、`highlightRuntime`、`RUNTIME_LANG_IDS` 与契约符号。
- `@greypan/md-to-meta/node`：Node 侧生成编排（`generate` 显式注入全量 `highlight` 与 sha256、`resolveGenerateOptionsList`、`sha256Prefix12`）、meta 序列化（`renderMetaModule`、`renderMetaTypes`）、主题 CSS（`renderCss`）、磁盘落盘/校验（`writeArtifacts`、`checkArtifacts`、`writeIfChanged`）与 `runCli`。
- `@greypan/md-to-meta/vite`：Vite 生成插件 `mdToMeta` 与虚拟主题插件 `mdToMetaTheme`（`virtual:mdm-theme.css`）。

## 命令行

本包提供 `md-to-meta` 命令用于 CI 无头校验与产物追平：

```bash
md-to-meta check <app-dir>...
md-to-meta write <app-dir>...
```

每个 `<app-dir>/vite.config.ts` 需具名导出 `mdToMetaOptions`（单份配置对象或配置数组）。`check` 只校验产物新鲜度不写盘，`write` 重新写入磁盘产物。

## 生成文件

生成文件需要提交。`output/**` 归宿主应用所有。每次运行时，生成器会写入 meta 模块、类型声明和 `codeblock` 目录。

不要手改生成文件。修改 Markdown，让插件重新生成。
