/**
 * 一篇 markdown 落成的通用结构节点。`label` 是块级标签名，唯一例外是 `codeblock`。
 *
 * 行内内容（加粗、链接、行内代码……）在解析期已渲染成 HTML 字符串放在 `content` 里；
 * `children` 只承载结构嵌套（列表、表格、引用块）。宿主按 `label` 决定用哪个元素渲染。
 */
export interface MetaNode {
  /** 块级标签名；`codeblock` 是围栏代码块的专用标签。 */
  label:
    | 'h1'
    | 'h2'
    | 'h3'
    | 'h4'
    | 'h5'
    | 'h6'
    | 'p'
    | 'ul'
    | 'ol'
    | 'li'
    | 'blockquote'
    | 'hr'
    | 'table'
    | 'tr'
    | 'th'
    | 'td'
    | 'img'
    | 'codeblock'
  /** 标题锚点，`section-<n>`；只有 `h1`–`h6` 有。 */
  id?: string
  /** 行内 HTML；`codeblock` 时是高亮后的整段 HTML。 */
  content?: string
  /** 结构嵌套（列表、表格、引用块）或列表项里的嵌套块。 */
  children?: MetaNode[]
  /** `img` 的源地址。 */
  src?: string
  /** `img` 的替代文本。 */
  alt?: string
  /** `img` 外层的链接地址；Markdown 链接包裹图片时存在。 */
  href?: string
  /** `codeblock` 的围栏语言名；无语言时为空串。 */
  lang?: string
  /** `codeblock` 的围栏元信息（如 `demo=parse-url`）；无元信息时省略。 */
  meta?: string
  /** `codeblock` 的代码文件相对路径，只用于显示与报错定位。 */
  path?: string
  /** `codeblock` 的加载 thunk，仅当 `lang` 命中 `codeblock.moduleLangs` 时存在。
   * 生成的模块里是字面 specifier 的动态 import，宿主可以直接调用它拿到可执行模块。
   */
  load?: () => Promise<unknown>
  /** 是否由构建期 `derive` 钩子自动衍生（非 Markdown 显式围栏，不落盘且不参与同源围栏数对齐）。 */
  derived?: boolean
}

/** 传给 `derive` 钩子的单节点围栏输入。 */
export interface FenceDeriveInput {
  readonly lang: string
  readonly code: string
  readonly meta?: string
}

/** `derive` 钩子产出的衍生代码块。 */
export interface DerivedFence {
  readonly lang: string
  readonly code: string
}

/** 可选的围栏衍生钩子：按单条围栏额外生成无需落盘的高亮节点（如 ts → js）。 */
export type FenceDeriveFn = (fence: FenceDeriveInput) => readonly DerivedFence[]

/** 代码围栏处理配置。 */
export interface MdToMetaCodeblockOptions {
  /**
   * 可选，默认 `[]`；为指定围栏语言在 `*.meta.js` 中生成宿主动态导入 `load: () => import(...)`。
   * 不影响围栏代码文件的落盘与扩展名映射；iframe 沙箱与纯展示文档无需配置。
   */
  readonly moduleLangs?: readonly string[]
  /** 可选，单节点围栏衍生钩子（仅生成额外高亮节点，不落盘、不带 `load`/`meta`/`path`）。 */
  readonly derive?: FenceDeriveFn
}

/** 通用 mdToMeta 插件的单条生成配置。 */
export interface MdToMetaOptions {
  /** 字面路径或 glob，相对 Vite root 解析；支持 string | string[]。 */
  readonly input: string | readonly string[]
  /** 产物目录，相对 Vite root 解析。 */
  readonly output: string
  /** 可选，代码围栏处理选项（模块导入语言白名单、衍生钩子）。 */
  readonly codeblock?: MdToMetaCodeblockOptions
}

/** 路径解析后的生成配置：`root` 用于解析 glob，`output` 是绝对路径。 */
export interface ResolvedOptions {
  readonly root: string
  readonly input: readonly string[]
  readonly output: string
  readonly codeblock: {
    readonly moduleLangs: readonly string[]
    readonly derive?: FenceDeriveFn
  }
}

/** 落盘前的内容；`path` 是绝对路径。 */
export interface GeneratedFile {
  path: string
  content: string
}

/** 围栏落成的代码文件；`path` 是相对 meta 模块的路径。 */
export interface CodeFile {
  path: string
  content: string
}

/** 一次生成的产出集合；`output` 是绝对路径，孤儿清扫以它为根。 */
export interface GenerateResult {
  files: GeneratedFile[]
  output: string
}
