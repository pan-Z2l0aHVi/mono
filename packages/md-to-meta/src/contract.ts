/**
 * 引擎输出契约：类名常量、纯文本读取函数、错误类型与通用节点类型。
 * 高亮 HTML 与虚拟主题样式（`virtual:mdm-theme.css`）各写一半，宿主（代码卡、复制、折叠）按这里的导出对齐，
 * 不抄字符串。只收「跨环境共享、零第三方依赖」的契约符号，不收宿主业务知识（ADR-0006）。
 *
 * 本模块是独立 exports 子路径 `@greypan/md-to-meta/contract`，严禁引入任何第三方运行时依赖或 `node:` 内建。
 */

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

/** 围栏落成的代码文件；`path` 是相对 meta 模块的路径。 */
export interface CodeFile {
  path: string
  content: string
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

/**
 * 可选的围栏衍生钩子：按单条围栏额外生成无需落盘的高亮节点（如 ts → js）。
 *
 * `generate()` 会跨多篇 Markdown 文档并发调用本钩子，实现必须保持纯函数语义、
 * 不依赖调用顺序且不读写跨文件共享可变状态。
 */
export type FenceDeriveFn = (fence: FenceDeriveInput) => readonly DerivedFence[]

/**
 * 生成失败一律抛这个错误：Vite 插件把它变成一次失败的构建，CLI 把它转成「一句原因 + 非零退出」。
 * 不静默补默认值，也不让表格里空着的一格或多出来的一节悄悄过去，这是本引擎存在的理由。
 */
export class DocError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DocError'
  }
}

export function fail(message: string): never {
  throw new DocError(message)
}

/** 围栏 `<pre>` 的主题类名：highlight 并到 shiki 的 `<pre>` 上，主题样式按它复位自带版式。 */
export const MDM_CODE_CLASS = 'mdm-code'

/** 标题类名：宿主渲染标题节点时挂它，主题样式给版式。 */
export const MDM_HEADING_CLASS = 'mdm-heading'

/** 正文容器类名：宿主渲染整篇 meta 时挂它。 */
export const MDM_MARKDOWN_CLASS = 'mdm-markdown'

/** 次要正文类名：在 `.mdm-markdown` 之上再加一档，主题样式调淡颜色。 */
export const MDM_MARKDOWN_SECONDARY_CLASS = 'mdm-markdown-secondary'

/** 表格横向滚动容器类名：宿主包裹 `<table>` 时挂它，窄屏不裁切也不破坏原生表格语义。 */
export const MDM_TABLE_WRAP_CLASS = 'mdm-table-wrap'

/**
 * 行号槽的类名：transformer 写它，`visibleText` 豁免它，主题样式排版它，宿主摘行号槽按它选。
 * 行号由 shiki 官方 transformer 按真实行号注入（空行也占一号）。
 */
export const LINE_NUMBER_CLASS = 'line-number'

/** shiki 核心按行包的 `<span class="line">`：每行恰好一个，`lineCountOf` 按它数行。 */
export const LINE_CLASS = 'line'

/** 行号槽整段（含数字）；`visibleText` 在剥标记之前先摘掉它。 */
const LINE_NUMBER_SPAN = new RegExp(`<span class="${LINE_NUMBER_CLASS}">[^<]*</span>`, 'g')

/** 每行的行 span 开头；`lineCountOf` 按它数行。 */
const LINE_SPAN = new RegExp(`<span class="${LINE_CLASS}"`, 'g')

const NAMED_ENTITIES: Record<string, string> = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' }

/**
 * 高亮 HTML 的可见文本：摘掉行号槽、剥掉标记、解掉实体。
 * 导出给宿主复用：宿主断言「页面显示的代码 == markdown 围栏」时量的是同一份可见文本。
 */
export function visibleText(html: string): string {
  return html
    .replace(LINE_NUMBER_SPAN, '')
    .replace(/<[^>]*>/g, '')
    .replace(
      /&#x([\da-f]+);|&#(\d+);|&([a-z]+);/gi,
      (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
        if (hex) return String.fromCodePoint(Number.parseInt(hex, 16))
        if (dec) return String.fromCodePoint(Number.parseInt(dec, 10))
        return (name && NAMED_ENTITIES[name.toLowerCase()]) || whole
      }
    )
}

/**
 * 高亮 HTML 的行数：shiki 每行恰好包一个 `<span class="line">`，按它数行不必解析整棵树。
 * 宿主判「代码卡要不要折叠」用这一份，不再各自手写数行正则。
 */
export function lineCountOf(html: string): number {
  return html.match(LINE_SPAN)?.length ?? 0
}
