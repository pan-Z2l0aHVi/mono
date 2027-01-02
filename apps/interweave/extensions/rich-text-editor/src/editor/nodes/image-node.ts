import {
  $createNodeSelection,
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  $nodesOfType,
  $setSelection,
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

import { resolveLocale, translate, type ExtensionLocale } from '../../i18n'
import { sanitizeUrl } from '../security'

const editorImageLocales = new WeakMap<LexicalEditor, ExtensionLocale>()

function getImageNodeLocale(editor: LexicalEditor): ExtensionLocale {
  return editorImageLocales.get(editor) ?? 'zh-CN'
}

export function setEditorImageLocale(editor: LexicalEditor, locale: string | null | undefined) {
  const resolved = resolveLocale(locale)
  const prev = editorImageLocales.get(editor)
  editorImageLocales.set(editor, resolved)
  if (prev === resolved) return
  editor.update(
    () => {
      for (const node of $nodesOfType(ImageNode)) {
        node.markDirty()
      }
    },
    { discrete: true, tag: 'history-merge' }
  )
}

export type ImageAlignment = 'left' | 'center' | 'right'

export interface InsertImagePayload {
  src: string
  alt?: string
  width?: number | null
  align?: ImageAlignment
}

export const INSERT_IMAGE_COMMAND: LexicalCommand<InsertImagePayload> = createCommand('INSERT_IMAGE_COMMAND')

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i

export function sanitizeImageUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed
  return sanitizeUrl(trimmed)
}

export function normalizeImageAlignment(raw: string | null | undefined): ImageAlignment {
  if (raw === 'center' || raw === 'right') return raw
  return 'left'
}

export function normalizeImageWidth(raw: unknown): number | null {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseFloat(raw) : Number.NaN
  if (!Number.isFinite(num) || num <= 0) return null
  return Math.max(48, Math.min(2000, Math.round(num)))
}

export type SerializedImageNode = Spread<
  {
    src: string
    alt: string
    width: number | null
    align: ImageAlignment
  },
  SerializedLexicalNode
>

function selectImageNode(editor: LexicalEditor, nodeKey: NodeKey): void {
  editor.update(() => {
    const selection = $createNodeSelection()
    selection.add(nodeKey)
    $setSelection(selection)
    const node = $getNodeByKey(nodeKey)
    if ($isImageNode(node)) node.markDirty()
  })
}

function updateImageNodeAttrs(
  editor: LexicalEditor,
  nodeKey: NodeKey,
  patch: Partial<{ alt: string; width: number | null; align: ImageAlignment }>
): void {
  editor.update(() => {
    const node = $getNodeByKey(nodeKey)
    if (!$isImageNode(node)) return
    if (patch.alt !== undefined) node.setAlt(patch.alt)
    if (patch.width !== undefined) node.setWidth(patch.width)
    if (patch.align !== undefined) node.setAlign(patch.align)
  })
}

function removeImageNode(editor: LexicalEditor, nodeKey: NodeKey): void {
  editor.update(() => {
    const node = $getNodeByKey(nodeKey)
    if ($isImageNode(node)) {
      node.remove()
    }
  })
}

function createToolbarButton(
  label: string,
  text: string,
  onClick: () => void,
  isActive = false,
  isDanger = false
): HTMLElement {
  const btn = document.createElement('web-ui-button')
  btn.setAttribute('variant', 'ghost')
  btn.setAttribute('data-img-toolbar-btn', 'true')
  if (isActive) btn.setAttribute('data-active', 'true')
  if (isDanger) btn.setAttribute('data-danger', 'true')
  btn.setAttribute('aria-label', label)
  btn.setAttribute('title', label)
  btn.textContent = text
  btn.addEventListener('mousedown', event => {
    event.preventDefault()
    event.stopPropagation()
  })
  btn.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    onClick()
  })
  return btn
}

export class ImageNode extends DecoratorNode<null> {
  __src: string
  __alt: string
  __width: number | null
  __align: ImageAlignment

  static override getType(): string {
    return 'image'
  }

  static override clone(node: ImageNode): ImageNode {
    return new ImageNode(node.__src, node.__alt, node.__width, node.__align, node.__key)
  }

  static override importJSON(serializedNode: SerializedImageNode): ImageNode {
    const safeSrc = sanitizeImageUrl(serializedNode.src) ?? ''
    return $createImageNode({
      src: safeSrc,
      alt: serializedNode.alt ?? '',
      width: normalizeImageWidth(serializedNode.width),
      align: normalizeImageAlignment(serializedNode.align)
    })
  }

  static override importDOM(): DOMConversionMap | null {
    return {
      img: () => ({
        conversion: (domNode: Node) => {
          if (!(domNode instanceof HTMLImageElement)) return null
          const safeSrc = sanitizeImageUrl(domNode.getAttribute('src'))
          if (!safeSrc) return null
          return {
            node: $createImageNode({
              src: safeSrc,
              alt: domNode.getAttribute('alt') ?? '',
              width: normalizeImageWidth(domNode.getAttribute('width')),
              align: normalizeImageAlignment(domNode.getAttribute('data-align') ?? domNode.getAttribute('align'))
            })
          }
        },
        priority: 1
      })
    }
  }

  constructor(src: string, alt = '', width: number | null = null, align: ImageAlignment = 'left', key?: NodeKey) {
    super(key)
    this.__src = src
    this.__alt = alt
    this.__width = normalizeImageWidth(width)
    this.__align = normalizeImageAlignment(align)
  }

  override exportJSON(): SerializedImageNode {
    return {
      ...super.exportJSON(),
      src: this.__src,
      alt: this.__alt,
      width: this.__width,
      align: this.__align,
      type: 'image',
      version: 1
    }
  }

  override exportDOM(): DOMExportOutput {
    const img = document.createElement('img')
    img.setAttribute('src', this.__src)
    if (this.__alt) img.setAttribute('alt', this.__alt)
    if (this.__width !== null) img.setAttribute('width', String(this.__width))
    if (this.__align !== 'left') img.setAttribute('data-align', this.__align)
    return { element: img }
  }

  getSrc(): string {
    return this.getLatest().__src
  }

  getAlt(): string {
    return this.getLatest().__alt
  }

  getWidth(): number | null {
    return this.getLatest().__width
  }

  getAlign(): ImageAlignment {
    return this.getLatest().__align
  }

  setAlt(alt: string): void {
    const writable = this.getWritable()
    writable.__alt = alt
  }

  setWidth(width: number | null): void {
    const writable = this.getWritable()
    writable.__width = normalizeImageWidth(width)
  }

  setAlign(align: ImageAlignment): void {
    const writable = this.getWritable()
    writable.__align = normalizeImageAlignment(align)
  }

  override isInline(): boolean {
    return false
  }

  private renderContent(wrapper: HTMLElement, editor: LexicalEditor): void {
    wrapper.setAttribute('data-align', this.__align)
    wrapper.setAttribute('data-node-key', this.__key)

    let frame = wrapper.querySelector<HTMLElement>('.iw-rte-img-frame')
    if (!frame) {
      frame = document.createElement('div')
      frame.className = 'iw-rte-img-frame'
      const img = document.createElement('img')
      img.className = 'iw-rte-img-el'
      img.draggable = false
      img.addEventListener('mousedown', event => {
        event.preventDefault()
        event.stopPropagation()
      })
      img.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        if (editor.isEditable()) {
          selectImageNode(editor, this.__key)
        }
      })

      const toolbar = document.createElement('web-ui-button-group')
      toolbar.className = 'iw-rte-img-toolbar wui-no-select'
      toolbar.setAttribute('role', 'toolbar')

      const leftHandle = document.createElement('div')
      leftHandle.className = 'iw-rte-img-handle iw-rte-img-handle-left'

      const rightHandle = document.createElement('div')
      rightHandle.className = 'iw-rte-img-handle iw-rte-img-handle-right'

      const bindResize = (handle: HTMLElement, side: 'left' | 'right') => {
        handle.addEventListener('pointerdown', event => {
          if (!editor.isEditable()) return
          event.preventDefault()
          event.stopPropagation()
          selectImageNode(editor, this.__key)
          const startX = event.clientX
          const startWidth = frame!.getBoundingClientRect().width
          const containerWidth = wrapper.getBoundingClientRect().width || 760
          let latestWidth = Math.round(startWidth)
          handle.setPointerCapture(event.pointerId)
          frame!.setAttribute('data-resizing', 'true')

          const onMove = (moveEvent: PointerEvent) => {
            const deltaX = moveEvent.clientX - startX
            const signedDelta = side === 'right' ? deltaX : -deltaX
            latestWidth = Math.max(48, Math.min(Math.round(containerWidth), Math.round(startWidth + signedDelta)))
            frame!.style.width = `${latestWidth}px`
          }

          const onUp = () => {
            handle.removeEventListener('pointermove', onMove)
            handle.removeEventListener('pointerup', onUp)
            handle.removeEventListener('pointercancel', onUp)
            frame!.removeAttribute('data-resizing')
            updateImageNodeAttrs(editor, this.__key, { width: latestWidth })
          }

          handle.addEventListener('pointermove', onMove)
          handle.addEventListener('pointerup', onUp)
          handle.addEventListener('pointercancel', onUp)
        })
      }

      bindResize(leftHandle, 'left')
      bindResize(rightHandle, 'right')

      frame.append(img, leftHandle, rightHandle, toolbar)
      wrapper.append(frame)
    }

    const img = frame.querySelector<HTMLImageElement>('.iw-rte-img-el')!
    if (img.getAttribute('src') !== this.__src) img.setAttribute('src', this.__src)
    if (img.getAttribute('alt') !== this.__alt) img.setAttribute('alt', this.__alt)

    if (this.__width !== null) {
      frame.style.width = `${this.__width}px`
    } else {
      frame.style.width = ''
    }

    const nodeLocale = getImageNodeLocale(editor)
    const leftHandle = frame.querySelector<HTMLElement>('.iw-rte-img-handle-left')
    if (leftHandle) leftHandle.setAttribute('aria-label', translate(nodeLocale, 'imageResizeLeft'))
    const rightHandle = frame.querySelector<HTMLElement>('.iw-rte-img-handle-right')
    if (rightHandle) rightHandle.setAttribute('aria-label', translate(nodeLocale, 'imageResizeRight'))

    const toolbar = frame.querySelector<HTMLElement>('.iw-rte-img-toolbar')!
    toolbar.setAttribute('aria-label', translate(nodeLocale, 'imageToolbar'))
    toolbar.replaceChildren()
    const nodeKey = this.__key

    toolbar.append(
      createToolbarButton(
        translate(nodeLocale, 'alignLeft'),
        translate(nodeLocale, 'alignLeftShort'),
        () => updateImageNodeAttrs(editor, nodeKey, { align: 'left' }),
        this.__align === 'left'
      ),
      createToolbarButton(
        translate(nodeLocale, 'alignCenter'),
        translate(nodeLocale, 'alignCenterShort'),
        () => updateImageNodeAttrs(editor, nodeKey, { align: 'center' }),
        this.__align === 'center'
      ),
      createToolbarButton(
        translate(nodeLocale, 'alignRight'),
        translate(nodeLocale, 'alignRightShort'),
        () => updateImageNodeAttrs(editor, nodeKey, { align: 'right' }),
        this.__align === 'right'
      ),
      createToolbarButton(
        translate(nodeLocale, 'width50'),
        '50%',
        () => {
          const containerWidth = wrapper.getBoundingClientRect().width || 720
          updateImageNodeAttrs(editor, nodeKey, { width: Math.round(containerWidth * 0.5) })
        },
        false
      ),
      createToolbarButton(
        translate(nodeLocale, 'width75'),
        '75%',
        () => {
          const containerWidth = wrapper.getBoundingClientRect().width || 720
          updateImageNodeAttrs(editor, nodeKey, { width: Math.round(containerWidth * 0.75) })
        },
        false
      ),
      createToolbarButton(
        translate(nodeLocale, 'widthAuto100'),
        '100%',
        () => updateImageNodeAttrs(editor, nodeKey, { width: null }),
        this.__width === null
      ),
      createToolbarButton(
        translate(nodeLocale, 'deleteImage'),
        translate(nodeLocale, 'deleteImageShort'),
        () => removeImageNode(editor, nodeKey),
        false,
        true
      )
    )

    // Sync selection highlight
    editor.getEditorState().read(() => {
      const sel = $getSelection()
      const selected = $isNodeSelection(sel) && sel.has(nodeKey)
      frame!.toggleAttribute('data-selected', selected)
    })
  }

  override createDOM(_config: EditorConfig, editor: LexicalEditor): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'iw-rte-image-block'
    wrapper.setAttribute('data-lexical-image-node', 'true')
    wrapper.setAttribute('contenteditable', 'false')
    this.renderContent(wrapper, editor)
    return wrapper
  }

  override updateDOM(prevNode: ImageNode, dom: HTMLElement, _config: EditorConfig): boolean {
    if (
      prevNode.__src !== this.__src ||
      prevNode.__alt !== this.__alt ||
      prevNode.__width !== this.__width ||
      prevNode.__align !== this.__align
    ) {
      const editor = (dom as HTMLElement & { __iwEditor?: LexicalEditor }).__iwEditor
      if (editor) {
        this.renderContent(dom, editor)
        return false
      }
      return true
    }
    return false
  }

  override decorate(editor: LexicalEditor): null {
    const dom = editor.getElementByKey(this.__key)
    if (dom) {
      ;(dom as HTMLElement & { __iwEditor?: LexicalEditor }).__iwEditor = editor
      this.renderContent(dom, editor)
    }
    return null
  }
}

export function $createImageNode(payload: InsertImagePayload): ImageNode {
  const safeSrc = sanitizeImageUrl(payload.src) ?? ''
  return new ImageNode(safeSrc, payload.alt ?? '', payload.width ?? null, payload.align ?? 'left')
}

export function $isImageNode(node: LexicalNode | null | undefined): node is ImageNode {
  return node instanceof ImageNode
}
