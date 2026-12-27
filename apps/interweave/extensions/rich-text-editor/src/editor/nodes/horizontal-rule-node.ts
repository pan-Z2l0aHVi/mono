import {
  $applyNodeReplacement,
  createCommand,
  DecoratorNode,
  type DOMConversionMap,
  type DOMConversionOutput,
  type DOMExportOutput,
  type LexicalCommand,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode
} from 'lexical'

export type SerializedHorizontalRuleNode = SerializedLexicalNode

export const INSERT_HORIZONTAL_RULE_COMMAND: LexicalCommand<void> = createCommand('INSERT_HORIZONTAL_RULE_COMMAND')

function convertHorizontalRuleElement(): DOMConversionOutput {
  return { node: $createHorizontalRuleNode() }
}

export class HorizontalRuleNode extends DecoratorNode<null> {
  static override getType(): string {
    return 'horizontalrule'
  }

  static override clone(node: HorizontalRuleNode): HorizontalRuleNode {
    return new HorizontalRuleNode(node.__key)
  }

  static override importJSON(_serializedNode: SerializedHorizontalRuleNode): HorizontalRuleNode {
    return $createHorizontalRuleNode()
  }

  static override importDOM(): DOMConversionMap | null {
    return {
      hr: () => ({
        conversion: convertHorizontalRuleElement,
        priority: 0
      })
    }
  }

  constructor(key?: NodeKey) {
    super(key)
  }

  override exportJSON(): SerializedHorizontalRuleNode {
    return {
      ...super.exportJSON(),
      type: 'horizontalrule',
      version: 1
    }
  }

  override exportDOM(): DOMExportOutput {
    return { element: document.createElement('hr') }
  }

  override createDOM(): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'iw-rte-hr-wrapper'
    wrapper.setAttribute('data-lexical-hr', 'true')
    wrapper.contentEditable = 'false'
    const hr = document.createElement('hr')
    hr.className = 'iw-rte-hr'
    wrapper.appendChild(hr)
    return wrapper
  }

  override updateDOM(): false {
    return false
  }

  override getTextContent(): string {
    return '\n'
  }

  override isInline(): false {
    return false
  }

  override decorate(): null {
    return null
  }
}

export function $createHorizontalRuleNode(): HorizontalRuleNode {
  return $applyNodeReplacement(new HorizontalRuleNode())
}

export function $isHorizontalRuleNode(node: LexicalNode | null | undefined): node is HorizontalRuleNode {
  return node instanceof HorizontalRuleNode
}
