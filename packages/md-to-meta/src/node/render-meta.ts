import type { MetaNode } from '../contract'

const MODULE_HEADER = `// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。`

const MODULE_DTS = `// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
import type { MetaNode } from '@greypan/md-to-meta'

declare const meta: MetaNode[]
export default meta
`

function serializeNode(node: MetaNode, indent: string): string {
  const fields: string[] = [`label: '${node.label}'`]
  if (node.id !== undefined) fields.push(`id: '${node.id}'`)
  if (node.content !== undefined) fields.push(`content: ${JSON.stringify(node.content)}`)
  if (node.src !== undefined) fields.push(`src: ${JSON.stringify(node.src)}`)
  if (node.alt !== undefined) fields.push(`alt: ${JSON.stringify(node.alt)}`)
  if (node.href !== undefined) fields.push(`href: ${JSON.stringify(node.href)}`)
  if (node.lang !== undefined) fields.push(`lang: ${JSON.stringify(node.lang)}`)
  if (node.meta !== undefined) fields.push(`meta: ${JSON.stringify(node.meta)}`)
  if (node.path !== undefined) fields.push(`path: '${node.path}'`)
  // 字面 specifier 才能被 Rollup 静态分析并按 chunk 切分；路径只来自引擎自己算出的相对路径。
  if (node.load !== undefined && node.path !== undefined) fields.push(`load: () => import('${node.path}')`)
  if (node.derived === true) fields.push('derived: true')
  if (node.children === undefined) return `${indent}{ ${fields.join(', ')} }`
  const inner = node.children.map(child => serializeNode(child, `${indent}  `)).join(',\n')
  return `${indent}{\n${fields.map(field => `${indent}  ${field}`).join(',\n')},\n${indent}  children: [\n${inner}\n${indent}  ]\n${indent}}`
}

/**
 * meta 模块。手写序列化而不是 `JSON.stringify`：`load` 必须落成字面的动态 import，
 * JSON 只能产出字符串。默认导出用 `const meta = …`，避开匿名 default export 的 lint 规则。
 */
export function renderMetaModule(nodes: readonly MetaNode[]): string {
  const body = nodes.map(node => serializeNode(node, '  ')).join(',\n')
  return `${MODULE_HEADER}

const meta = [
${body}
]

export default meta
`
}

/** 与 meta 模块并排的类型声明：根 tsconfig 未开 `allowJs`，没有它宿主拿到的是 any。 */
export function renderMetaTypes(): string {
  return MODULE_DTS
}
