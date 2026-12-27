import {
  $applyNodeReplacement,
  createCommand,
  DecoratorNode,
  type DOMConversionMap,
  type DOMExportOutput,
  type EditorConfig,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type Spread
} from 'lexical'

import { isValidCustomElementTag, sanitizeComponentAttributes, type WebComponentAttributeSchema } from '../security'

export interface WebComponentDefinition {
  /** Custom element tag name, e.g. `iw-callout`. Must contain a hyphen. */
  tag: string
  /** Optional custom element constructor to auto-define idempotently in `customElements`. */
  elementClass?: CustomElementConstructor
  /** Display key or identifier for UI lookup (never hardcode user-facing copy here if i18n is needed). */
  id: string
  /** Allowed attribute schemas with strict type validation. */
  attributes: readonly WebComponentAttributeSchema[]
  /** Default attributes used when inserted via slash menu or toolbar. */
  defaultAttributes?: Record<string, string>
  /** Default plain-text body content when inserted. */
  defaultContent?: string
  /** Whether the component supports inner plain text content. Defaults to true. */
  hasContent?: boolean
}

export interface WebComponentEditRequest {
  nodeKey: string
  tag: string
  attributes: Record<string, string>
  content: string
  anchorElement: HTMLElement
}

export const WEB_COMPONENT_EDIT_EVENT = 'iw-web-component-edit'

export const INSERT_WEB_COMPONENT_COMMAND: LexicalCommand<{
  tag: string
  attributes?: Record<string, string>
  content?: string
}> = createCommand('INSERT_WEB_COMPONENT_COMMAND')

class WebComponentRegistryImpl {
  private readonly definitions = new Map<string, WebComponentDefinition>()

  register(definition: WebComponentDefinition): void {
    const tag = definition.tag.toLowerCase().trim()
    if (!isValidCustomElementTag(tag)) {
      throw new Error(`Invalid custom element tag name: "${definition.tag}"`)
    }

    const normalized: WebComponentDefinition = {
      ...definition,
      tag,
      hasContent: definition.hasContent ?? true
    }

    this.definitions.set(tag, normalized)

    if (normalized.elementClass && typeof customElements !== 'undefined') {
      if (!customElements.get(tag)) {
        customElements.define(tag, normalized.elementClass)
      }
    }
  }

  unregister(tag: string): boolean {
    return this.definitions.delete(tag.toLowerCase().trim())
  }

  get(tag: string): WebComponentDefinition | undefined {
    return this.definitions.get(tag.toLowerCase().trim())
  }

  has(tag: string): boolean {
    return this.definitions.has(tag.toLowerCase().trim())
  }

  list(): WebComponentDefinition[] {
    return Array.from(this.definitions.values())
  }
}

export const webComponentRegistry = new WebComponentRegistryImpl()

export function registerWebComponent(definition: WebComponentDefinition): void {
  webComponentRegistry.register(definition)
}

export function unregisterWebComponent(tag: string): boolean {
  return webComponentRegistry.unregister(tag)
}

export function getWebComponentDefinition(tag: string): WebComponentDefinition | undefined {
  return webComponentRegistry.get(tag)
}

export function listWebComponentDefinitions(): WebComponentDefinition[] {
  return webComponentRegistry.list()
}

export type SerializedWebComponentNode = Spread<
  {
    tag: string
    attributes: Record<string, string>
    content: string
  },
  SerializedLexicalNode
>

function normalizeAttributesForTag(tag: string, rawAttributes?: Record<string, unknown>): Record<string, string> {
  const def = webComponentRegistry.get(tag)
  if (!def) {
    return Object.create(null)
  }
  return sanitizeComponentAttributes(rawAttributes, def.attributes).attributes
}

function applyAttributesToElement(
  el: HTMLElement,
  tag: string,
  attributes: Record<string, string>,
  content: string
): void {
  const def = webComponentRegistry.get(tag)
  const sanitized = def ? sanitizeComponentAttributes(attributes, def.attributes).attributes : Object.create(null)

  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase()
    if (!(name in sanitized)) {
      el.removeAttribute(attr.name)
    }
  }

  for (const [key, value] of Object.entries(sanitized)) {
    el.setAttribute(key, String(value))
  }

  el.textContent = content
}

export class WebComponentNode extends DecoratorNode<null> {
  __tag: string
  __attributes: Record<string, string>
  __content: string

  static override getType(): string {
    return 'web-component'
  }

  static override clone(node: WebComponentNode): WebComponentNode {
    const copiedAttrs: Record<string, string> = Object.create(null)
    for (const [k, v] of Object.entries(node.__attributes)) {
      copiedAttrs[k] = v
    }
    return new WebComponentNode(node.__tag, copiedAttrs, node.__content, node.__key)
  }

  static override importJSON(serializedNode: SerializedWebComponentNode): WebComponentNode {
    const tag = typeof serializedNode.tag === 'string' ? serializedNode.tag.toLowerCase().trim() : ''
    const safeAttrs = normalizeAttributesForTag(tag, serializedNode.attributes)
    const content = typeof serializedNode.content === 'string' ? serializedNode.content : ''
    return $createWebComponentNode(tag, safeAttrs, content)
  }

  /**
   * Explicitly returns `null` to prevent untrusted HTML clipboard paste from hydrating
   * arbitrary custom elements. Internal drag/duplicate/undo uses Lexical JSON & `clone()`.
   */
  static override importDOM(): DOMConversionMap | null {
    return null
  }

  constructor(tag: string, attributes: Record<string, string> = {}, content = '', key?: NodeKey) {
    super(key)
    const normalizedTag = tag.toLowerCase().trim()
    this.__tag = normalizedTag
    this.__attributes = normalizeAttributesForTag(normalizedTag, attributes)
    this.__content = content
  }

  override exportJSON(): SerializedWebComponentNode {
    const plainAttrs: Record<string, string> = {}
    for (const [k, v] of Object.entries(this.__attributes)) {
      plainAttrs[k] = v
    }
    return {
      ...super.exportJSON(),
      type: 'web-component',
      version: 1,
      tag: this.__tag,
      attributes: plainAttrs,
      content: this.__content
    }
  }

  override exportDOM(): DOMExportOutput {
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-web-component-tag', this.__tag)
    wrapper.textContent = this.__content
    return { element: wrapper }
  }

  getTag(): string {
    return this.getLatest().__tag
  }

  getAttributes(): Record<string, string> {
    const latest = this.getLatest().__attributes
    const copy: Record<string, string> = Object.create(null)
    for (const [k, v] of Object.entries(latest)) {
      copy[k] = v
    }
    return copy
  }

  getContent(): string {
    return this.getLatest().__content
  }

  setAttributes(attributes: Record<string, string>): void {
    const writable = this.getWritable()
    writable.__attributes = normalizeAttributesForTag(writable.__tag, attributes)
  }

  setContent(content: string): void {
    const writable = this.getWritable()
    writable.__content = content
  }

  override createDOM(_config: EditorConfig, editor?: LexicalEditor): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'iw-rte-web-component-wrapper'
    wrapper.setAttribute('data-lexical-web-component', this.__tag)
    wrapper.contentEditable = 'false'

    const def = webComponentRegistry.get(this.__tag)
    if (def && isValidCustomElementTag(this.__tag)) {
      if (def.elementClass && typeof customElements !== 'undefined' && !customElements.get(this.__tag)) {
        customElements.define(this.__tag, def.elementClass)
      }
      const customEl = document.createElement(this.__tag)
      applyAttributesToElement(customEl, this.__tag, this.__attributes, this.__content)
      wrapper.appendChild(customEl)
    } else {
      const fallback = document.createElement('div')
      fallback.className = 'iw-rte-web-component-fallback'
      fallback.textContent = `<${this.__tag}>${this.__content}</${this.__tag}>`
      wrapper.appendChild(fallback)
    }

    const nodeKey = this.getKey()
    wrapper.addEventListener('dblclick', event => {
      if (editor && !editor.isEditable()) return
      event.preventDefault()
      event.stopPropagation()

      let latestTag = this.__tag
      let latestAttrs = this.__attributes
      let latestContent = this.__content

      if (editor) {
        editor.getEditorState().read(() => {
          const latest = this.getLatest()
          latestTag = latest.__tag
          latestAttrs = latest.getAttributes()
          latestContent = latest.__content
        })
      }

      wrapper.dispatchEvent(
        new CustomEvent<WebComponentEditRequest>(WEB_COMPONENT_EDIT_EVENT, {
          bubbles: true,
          composed: true,
          detail: {
            nodeKey,
            tag: latestTag,
            attributes: latestAttrs,
            content: latestContent,
            anchorElement: wrapper
          }
        })
      )
    })

    return wrapper
  }

  override updateDOM(prevNode: WebComponentNode, dom: HTMLElement): boolean {
    if (prevNode.__tag !== this.__tag) {
      return true
    }

    const child = dom.firstElementChild as HTMLElement | null
    if (!child || child.tagName.toLowerCase() !== this.__tag) {
      return true
    }

    applyAttributesToElement(child, this.__tag, this.__attributes, this.__content)
    return false
  }

  override getTextContent(): string {
    return this.getLatest().__content
  }

  override isInline(): false {
    return false
  }

  override decorate(): null {
    return null
  }
}

export function $createWebComponentNode(
  tag: string,
  attributes: Record<string, string> = {},
  content = ''
): WebComponentNode {
  return $applyNodeReplacement(new WebComponentNode(tag, attributes, content))
}

export function $isWebComponentNode(node: LexicalNode | null | undefined): node is WebComponentNode {
  return node instanceof WebComponentNode
}
