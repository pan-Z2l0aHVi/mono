<script lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import {
  createTableScrollBinder,
  fenceGroupVariants,
  groupedMetaNodes,
  headingMarkLevel,
  isHeadingLabel,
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
import { defineComponent, h, type PropType, type VNode } from 'vue'

import Codeblock from '../codeblock/index.vue'

const HEADING_MARK_ICONS = {
  1: cooliconsHeading1Bulk,
  2: cooliconsHeading2Bulk,
  3: cooliconsHeading3Bulk,
  4: cooliconsHeading4Bulk,
  5: cooliconsHeading5Bulk,
  6: cooliconsHeading6Bulk
} as const

const bindTableScroll = createTableScrollBinder(appScrollbarsOptions)

/**
 * 通用 meta 渲染：按 `label` 顺序渲染节点数组，宿主只负责「用哪个元素、挂什么类」。
 * 行内内容在生成期已是 HTML，原样写进 `content`；`children` 只承载结构嵌套。
 *
 * 一条示例的两份源码在文档里是相邻的 `tsx` 与 `vue` 围栏，分组判据在 `@greypan/doc-demo-kit`；
 * 命中配对的合成一张卡由工具条切换，其余围栏各自一张卡。
 */
function renderNodes(nodes: readonly MetaNode[], preview: boolean, variantLabel?: string): VNode[] {
  return groupedMetaNodes(nodes).map(group =>
    group.length > 1
      ? h(Codeblock, { nodes: group, preview, variants: fenceGroupVariants(group), switchLabel: variantLabel })
      : renderNode(group[0]!, preview, variantLabel)
  )
}

function renderNode(node: MetaNode, preview: boolean, variantLabel?: string): VNode {
  if (node.label === 'codeblock') return h(Codeblock, { nodes: [node], preview })
  if (node.label === 'img') {
    const image = h('img', { src: node.src, alt: node.alt ?? '', loading: 'lazy', decoding: 'async' })
    return node.href ? h('a', { href: node.href }, [image]) : image
  }

  const properties: Record<string, unknown> = {}
  if (node.id) properties.id = node.id
  if (isHeadingLabel(node.label)) {
    properties.class = 'mdm-heading'
    // 整段标题文字就是 permalink：点击后地址栏落到稳定 id，左侧常驻级别图标。
    if (node.id) {
      const markLevel = headingMarkLevel(node.label)
      const markIcon = markLevel ? HEADING_MARK_ICONS[markLevel] : null
      return h(node.label, properties, [
        h('a', { class: 'mdm-heading-link', href: `#${node.id}` }, [
          markIcon
            ? h('web-ui-icon', { class: 'mdm-heading-mark', icon: markIcon, size: 18, 'aria-hidden': 'true' })
            : null,
          h('span', { innerHTML: node.content ?? '' })
        ])
      ])
    }
  }
  if (node.content) properties.innerHTML = node.content

  const children = node.children ? renderNodes(node.children, preview, variantLabel) : undefined

  /*
   * html 的行本来就只允许出现在 `tbody` / `thead` 下；meta 里表格只有一串 `tr`，
   * 宿主按元素语义补这一层。
   */
  if (node.label === 'table') {
    return h('div', { class: MDM_TABLE_SHELL_CLASS }, [
      h('div', { class: MDM_TABLE_GLOW_LEFT_CLASSES, 'aria-hidden': 'true' }),
      h('div', { class: MDM_TABLE_GLOW_RIGHT_CLASSES, 'aria-hidden': 'true' }),
      h('div', { class: MDM_TABLE_WRAP_CLASS, ref: bindTableScroll }, [h('table', properties, [h('tbody', children)])])
    ])
  }

  return h(node.label, properties, children)
}

export default defineComponent({
  name: 'MetaComp',
  props: {
    // 语种控制器里的文档是 `readonly` 的：渲染只读，不该为了类型多拷贝一层。
    nodes: { type: Array as PropType<readonly MetaNode[]>, required: true },
    /** 代码块是否渲染 `load` 来的运行示例；只读上下文（如 changelog）可以关掉。 */
    preview: { type: Boolean, default: true },
    variantLabel: { type: String, default: undefined }
  },
  setup(props) {
    return () => renderNodes(props.nodes, props.preview, props.variantLabel)
  }
})
</script>
