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
  MDM_TABLE_SHELL_CLASS,
  tsJsFlavorOf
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

import Codeblock from './components/codeblock/index.vue'

const HEADING_MARK_ICONS = {
  1: cooliconsHeading1Bulk,
  2: cooliconsHeading2Bulk,
  3: cooliconsHeading3Bulk,
  4: cooliconsHeading4Bulk,
  5: cooliconsHeading5Bulk,
  6: cooliconsHeading6Bulk
} as const

const GROUP_OPTIONS = { flavorOf: tsJsFlavorOf, primaryFlavor: 'ts' } as const
const bindTableScroll = createTableScrollBinder(appScrollbarsOptions)

function renderNodes(nodes: readonly MetaNode[], preview: boolean, docKey?: string, variantLabel?: string): VNode[] {
  return groupedMetaNodes(nodes, GROUP_OPTIONS).map(group =>
    group.length > 1
      ? h(Codeblock, { nodes: group, preview, docKey, variants: fenceGroupVariants(group), switchLabel: variantLabel })
      : renderNode(group[0]!, preview, docKey, variantLabel)
  )
}

function renderNode(node: MetaNode, preview: boolean, docKey?: string, variantLabel?: string): VNode {
  if (node.label === 'codeblock') return h(Codeblock, { nodes: [node], preview, docKey })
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

  const children = node.children ? renderNodes(node.children, preview, docKey, variantLabel) : undefined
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
    nodes: { type: Array as PropType<readonly MetaNode[]>, required: true },
    preview: { type: Boolean, default: true },
    docKey: { type: String, default: undefined },
    variantLabel: { type: String, default: undefined }
  },
  setup(props) {
    return () => renderNodes(props.nodes, props.preview, props.docKey, props.variantLabel)
  }
})
</script>
