import appScrollbarsOptions from '@greypan/app-scrollbars'
import {
  createTableScrollBinder,
  fenceGroupVariants,
  groupedMetaNodes,
  headingMarkLevel,
  MDM_TABLE_GLOW_LEFT_CLASSES,
  MDM_TABLE_GLOW_RIGHT_CLASSES,
  MDM_TABLE_SHELL_CLASS
} from '@greypan/doc-demo-kit'
import {
  cooliconsHeading1Bulk,
  cooliconsHeading2Bulk,
  cooliconsHeading3Bulk,
  cooliconsHeading4Bulk,
  cooliconsHeading5Bulk,
  cooliconsHeading6Bulk
} from '@greypan/icons/coolicons'
import type { MetaNode } from '@greypan/md-to-meta'
import { MDM_TABLE_WRAP_CLASS } from '@greypan/md-to-meta/contract'
import { createElement } from 'react'

import Codeblock from '../codeblock'

const HEADING_MARK_ICONS = {
  1: cooliconsHeading1Bulk,
  2: cooliconsHeading2Bulk,
  3: cooliconsHeading3Bulk,
  4: cooliconsHeading4Bulk,
  5: cooliconsHeading5Bulk,
  6: cooliconsHeading6Bulk
} as const

const bindTableScroll = createTableScrollBinder(appScrollbarsOptions)

interface MetaCompProps {
  nodes: readonly MetaNode[]
  /** 代码块是否渲染 `load` 来的运行示例；只读上下文（如 changelog）可以关掉。 */
  preview?: boolean
  variantLabel?: string
}

/**
 * 通用 meta 渲染：按 `label` 顺序渲染节点数组，宿主只负责「用哪个元素、挂什么类」。
 * 行内内容在生成期已是 HTML，原样写进 `content`；`children` 只承载结构嵌套。
 */
export function MetaComp({ nodes, preview = true, variantLabel }: MetaCompProps) {
  return (
    <>
      {groupedMetaNodes(nodes).map((group, index) => (
        <MetaNodeView key={index} nodes={group} preview={preview} variantLabel={variantLabel} />
      ))}
    </>
  )
}

function MetaNodeView({
  nodes,
  preview,
  variantLabel
}: {
  nodes: readonly MetaNode[]
  preview: boolean
  variantLabel?: string
}) {
  const node = nodes[0]
  if (!node) return null
  if (node.label === 'codeblock')
    return <Codeblock nodes={nodes} preview={preview} variants={fenceGroupVariants(nodes)} switchLabel={variantLabel} />
  if (node.label === 'img') {
    const image = <img src={node.src} alt={node.alt ?? ''} loading="lazy" decoding="async" />
    return node.href ? <a href={node.href}>{image}</a> : image
  }

  const properties: Record<string, unknown> = {}
  if (node.id) properties.id = node.id
  if (/^h[1-6]$/.test(node.label)) {
    properties.className = 'mdm-heading'
    // 整段标题文字就是 permalink：点击后地址栏落到稳定 id，左侧常驻级别图标。
    if (node.id) {
      const markLevel = headingMarkLevel(node.label)
      const markIcon = markLevel ? HEADING_MARK_ICONS[markLevel] : null
      return createElement(
        node.label,
        properties,
        <a key="permalink" href={`#${node.id}`} className="mdm-heading-link">
          {markIcon && <web-ui-icon className="mdm-heading-mark" icon={markIcon} size={18} aria-hidden="true" />}
          <span dangerouslySetInnerHTML={{ __html: node.content ?? '' }} />
        </a>
      )
    }
  }
  if (node.content) properties.dangerouslySetInnerHTML = { __html: node.content }

  const children =
    node.children &&
    groupedMetaNodes(node.children).map((group, index) => (
      <MetaNodeView key={index} nodes={group} preview={preview} variantLabel={variantLabel} />
    ))

  /*
   * html 的行本来就只允许出现在 `tbody` / `thead` 下，React 的开发期校验也会因为
   * `table > tr` 直接告警；meta 里表格只有一串 `tr`，宿主按元素语义补这一层。
   */
  if (node.label === 'table') {
    return (
      <div className={MDM_TABLE_SHELL_CLASS}>
        <div className={MDM_TABLE_GLOW_LEFT_CLASSES} aria-hidden="true" />
        <div className={MDM_TABLE_GLOW_RIGHT_CLASSES} aria-hidden="true" />
        <div ref={bindTableScroll} className={MDM_TABLE_WRAP_CLASS}>
          {createElement('table', properties, createElement('tbody', null, children))}
        </div>
      </div>
    )
  }

  return createElement(node.label, properties, children)
}
