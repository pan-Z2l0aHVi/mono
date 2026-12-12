import type { FenceDeriveFn } from '../contract'

/** 代码围栏处理配置。 */
export interface MdToMetaCodeblockOptions {
  /**
   * 可选，默认 `[]`；为指定围栏语言在 `*.meta.js` 中生成宿主动态导入 `load: () => import(...)`。
   * 不影响围栏代码文件的落盘与扩展名映射；iframe 沙箱与纯展示文档无需配置。
   */
  readonly moduleLangs?: readonly string[]
  /**
   * 可选，单节点围栏衍生钩子（仅生成额外高亮节点，不落盘、不带 `load`/`meta`/`path`）。
   * 会被跨多篇 Markdown 并发调用，实现必须无状态且不依赖调用顺序。
   */
  readonly derive?: FenceDeriveFn
}

/** 通用 mdToMeta 的单条生成配置。 */
export interface MdToMetaOptions {
  /** 字面路径或 glob，相对 root 解析；支持 string | string[]。 */
  readonly input: string | readonly string[]
  /** 产物目录，相对 root 解析。 */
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

/** 一次生成的产出集合；`output` 是绝对路径，孤儿清扫以它为根。 */
export interface GenerateResult {
  files: GeneratedFile[]
  output: string
}
