import { registerWebComponent, type WebComponentDefinition } from './web-component-node'

export const CALLOUT_TYPES = ['info', 'tip', 'warning', 'danger'] as const
export type CalloutType = (typeof CALLOUT_TYPES)[number]

const CALLOUT_ICONS: Record<CalloutType, string> = {
  info: 'ℹ',
  tip: '✦',
  warning: '⚠',
  danger: '✕'
}

const CALLOUT_STYLES = `
:host {
  display: block;
  margin: 0.75rem 0;
  font-family: inherit;
}

.callout {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: 0.5rem;
  border: 1px solid var(--callout-border, var(--wui-color-border, rgba(128, 128, 128, 0.25)));
  border-left-width: 3px;
  border-left-color: var(--callout-accent, var(--wui-color-accent, #3b82f6));
  background: var(--callout-bg, var(--wui-color-surface-subtle, rgba(59, 130, 246, 0.08)));
  color: var(--wui-color-text, inherit);
  line-height: 1.6;
  cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease;
}

.callout[data-type="info"] {
  --callout-accent: var(--wui-color-accent, #3b82f6);
  --callout-bg: color-mix(in srgb, var(--wui-color-accent, #3b82f6) 8%, transparent);
  --callout-border: color-mix(in srgb, var(--wui-color-accent, #3b82f6) 24%, transparent);
}

.callout[data-type="tip"] {
  --callout-accent: #10b981;
  --callout-bg: color-mix(in srgb, #10b981 9%, transparent);
  --callout-border: color-mix(in srgb, #10b981 26%, transparent);
}

.callout[data-type="warning"] {
  --callout-accent: #f59e0b;
  --callout-bg: color-mix(in srgb, #f59e0b 10%, transparent);
  --callout-border: color-mix(in srgb, #f59e0b 28%, transparent);
}

.callout[data-type="danger"] {
  --callout-accent: #ef4444;
  --callout-bg: color-mix(in srgb, #ef4444 9%, transparent);
  --callout-border: color-mix(in srgb, #ef4444 26%, transparent);
}

.icon {
  flex: none;
  width: 1.375rem;
  height: 1.375rem;
  border-radius: 9999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--callout-accent);
  background: color-mix(in srgb, var(--callout-accent) 16%, transparent);
  margin-top: 0.125rem;
  user-select: none;
}

.body {
  min-width: 0;
  flex: 1;
}

.title {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--wui-color-text, inherit);
  margin-bottom: 0.2rem;
}

.title:empty {
  display: none;
}

.content {
  font-size: 0.9375rem;
  color: var(--wui-color-text-secondary, inherit);
  white-space: pre-wrap;
  word-break: break-word;
}
`

function normalizeCalloutType(raw: string | null): CalloutType {
  if (raw && (CALLOUT_TYPES as readonly string[]).includes(raw)) {
    return raw as CalloutType
  }
  return 'info'
}

export class IwCalloutElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['type', 'title']
  }

  private readonly root: ShadowRoot
  private readonly containerEl: HTMLDivElement
  private readonly iconEl: HTMLSpanElement
  private readonly titleEl: HTMLDivElement
  private readonly contentEl: HTMLDivElement
  private mutationObserver: MutationObserver | null = null

  constructor() {
    super()
    this.root = this.attachShadow({ mode: 'open' })

    const styleEl = document.createElement('style')
    styleEl.textContent = CALLOUT_STYLES

    this.containerEl = document.createElement('div')
    this.containerEl.className = 'callout'
    this.containerEl.setAttribute('part', 'container')

    this.iconEl = document.createElement('span')
    this.iconEl.className = 'icon'
    this.iconEl.setAttribute('aria-hidden', 'true')

    const bodyEl = document.createElement('div')
    bodyEl.className = 'body'

    this.titleEl = document.createElement('div')
    this.titleEl.className = 'title'

    this.contentEl = document.createElement('div')
    this.contentEl.className = 'content'

    bodyEl.append(this.titleEl, this.contentEl)
    this.containerEl.append(this.iconEl, bodyEl)
    this.root.append(styleEl, this.containerEl)
  }

  connectedCallback(): void {
    this.syncRender()
    if (!this.mutationObserver && typeof MutationObserver !== 'undefined') {
      this.mutationObserver = new MutationObserver(() => {
        this.syncRender()
      })
      this.mutationObserver.observe(this, {
        childList: true,
        characterData: true,
        subtree: true
      })
    }
  }

  disconnectedCallback(): void {
    if (this.mutationObserver) {
      this.mutationObserver.disconnect()
      this.mutationObserver = null
    }
  }

  attributeChangedCallback(): void {
    this.syncRender()
  }

  private syncRender(): void {
    const type = normalizeCalloutType(this.getAttribute('type'))
    const title = this.getAttribute('title') ?? ''
    this.containerEl.setAttribute('data-type', type)
    this.iconEl.textContent = CALLOUT_ICONS[type]
    this.titleEl.textContent = title
    this.contentEl.textContent = this.textContent ?? ''
  }
}

export const IW_CALLOUT_DEFINITION: WebComponentDefinition = {
  id: 'callout',
  tag: 'iw-callout',
  elementClass: IwCalloutElement,
  attributes: [
    {
      name: 'type',
      type: 'enum',
      options: CALLOUT_TYPES,
      defaultValue: 'info'
    },
    {
      name: 'title',
      type: 'string',
      defaultValue: ''
    }
  ],
  defaultAttributes: {
    type: 'info',
    title: ''
  },
  defaultContent: '',
  hasContent: true
}

let builtinsRegistered = false

export function ensureBuiltinWebComponentsRegistered(): void {
  if (builtinsRegistered) return
  registerWebComponent(IW_CALLOUT_DEFINITION)
  builtinsRegistered = true
}
