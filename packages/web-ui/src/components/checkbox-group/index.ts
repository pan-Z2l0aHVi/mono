import { html, LitElement, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'

import { customElement } from '@/shared/custom-element'
import { FormAssociated, FormAssociationController } from '@/shared/form-association'
import { defineGroupCoordinator, GroupController } from '@/shared/group-management'
import { normalizeLiteral } from '@/shared/normalize'

import type { WebUiCheckbox } from '../checkbox'

import style from './style.css?inline'

const ALLOWED_DIRECTIONS = ['horizontal', 'vertical'] as const

@customElement('web-ui-checkbox-group')
export class WebUiCheckboxGroup extends FormAssociated(LitElement) {
  static override styles = unsafeCSS(style)
  @property({ type: String, reflect: true }) name = ''
  @property({ type: Boolean, reflect: true }) disabled = false
  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: String, attribute: 'aria-label', reflect: true }) override ariaLabel: string | null = null
  @property({ type: String, attribute: 'aria-labelledby', reflect: true }) ariaLabelledby: string | undefined

  @property({ type: String, reflect: true })
  get direction(): 'horizontal' | 'vertical' {
    return this._direction
  }
  set direction(v: string) {
    const old = this._direction
    this._direction = normalizeLiteral(v, ALLOWED_DIRECTIONS, 'vertical')
    this.requestUpdate('direction', old)
  }
  private _direction: 'horizontal' | 'vertical' = 'vertical'

  @state() private _value: string[] = []

  private readonly _groupController = new GroupController(
    this,
    defineGroupCoordinator<WebUiCheckbox, string[]>({
      host: this,
      getItems: () => [...this.querySelectorAll<WebUiCheckbox>('web-ui-checkbox')],
      getValue: () => this._value,
      setValue: value => {
        this.value = value
      },
      getDisabled: () => this._isDisabled,
      isItem: (target): target is WebUiCheckbox => target instanceof HTMLElement && target.matches('web-ui-checkbox'),
      isItemSelected: (checkbox, value) => value.includes(checkbox.value),
      getNextValue: (checkbox, value) =>
        checkbox.checked ? [...new Set([...value, checkbox.value])] : value.filter(item => item !== checkbox.value),
      valuesEqual: (a, b) => a.length === b.length && a.every((value, index) => value === b[index]),
      copyValue: value => [...value],
      setItemSelected: (checkbox, selected) => {
        checkbox.checked = selected
      },
      dispatchValueChange: () => {
        this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      }
    }).make(),
    // 每次成员集合同步后把组值剪到现存成员范围内
    { afterSync: () => this._pruneRemovedMembers() }
  )

  /**
   * 成员被移除后，它的 value 会作为不可见、也取消不掉的幽灵值留在组值里，
   * 并能继续进 FormData。这里以「曾经出现在成员里、现在消失了」为剪枝条件。
   *
   * 不能用「不在现存成员里就剪」：v-if / 异步渲染下组值常常先于成员出现，
   * 那样会把合法的预设值当成幽灵值清掉。
   */
  private _knownMemberValues = new Set<string>()

  private _pruneRemovedMembers() {
    const items = [...this.querySelectorAll<WebUiCheckbox>('web-ui-checkbox')]
    if (items.length === 0) return
    const alive = new Set(items.map(item => item.value))
    const next = this._value.filter(value => alive.has(value) || !this._knownMemberValues.has(value))
    this._knownMemberValues = alive
    if (next.length !== this._value.length) this.value = next
  }

  get value(): string[] {
    return this._value
  }

  set value(v: string[]) {
    const old = this._value
    this._value = [...v]
    this._formAssociation.sync()
    this.requestUpdate('value', old)
  }

  private get _isDisabled(): boolean {
    return this.disabled || this._formAssociation.isFormDisabled()
  }

  private readonly _formAssociation = new FormAssociationController<string[]>(this, {
    initialize: () => {
      const attributeValue = this.getAttribute('value')
      if (attributeValue !== null) this.value = attributeValue.split(',').filter(Boolean)
    },
    getState: () => this._value,
    setState: value => {
      this.value = value
    },
    copyState: value => [...value],
    getFormValue: () => {
      if (!this.name || this._value.length === 0) return null
      const formData = new FormData()
      this._value.forEach(value => formData.append(this.name, value))
      return formData
    },
    getFormState: () => JSON.stringify(this._value),
    restoreState: state => {
      if (typeof state !== 'string') return
      try {
        const value = JSON.parse(state)
        if (Array.isArray(value) && value.every(item => typeof item === 'string')) this.value = value
      } catch {
        // 忽略无法解析的历史表单状态。
      }
    },
    syncValidity: () => this._syncValidity(),
    onDisabledChange: () => {
      this._syncHostSemantics()
      this._groupController.sync()
    }
  })

  override connectedCallback() {
    this._syncHostSemantics()
    super.connectedCallback()
  }

  override updated() {
    this._syncHostSemantics()
  }

  private _syncHostSemantics() {
    this.setAttribute('role', 'group')
    this.setAttribute('aria-disabled', String(this._isDisabled))
  }

  private _syncValidity() {
    const internals = this._formAssociation.getInternals()
    if (!internals || typeof internals.setValidity !== 'function') return
    if (this._isDisabled || !this.required || this._value.length > 0) {
      internals.setValidity({})
      return
    }
    internals.setValidity({ valueMissing: true }, 'Select at least one option')
  }

  override render() {
    return html`<div class="wui-checkbox-group"><slot></slot></div>`
  }

  declare readonly $events: {
    input: Event
    change: Event
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-checkbox-group': WebUiCheckboxGroup
  }
}
