import type { TokenSelectionAriaLabels, WebUiCombobox, WebUiEventName, WebUiMultiSelect } from '@greypan/web-ui'
import { useRef, useState } from 'react'

function consume(..._values: unknown[]): void {}

export function MultiSelectComboboxTypingFixture() {
  const multiSelectRef = useRef<WebUiMultiSelect>(null)
  const comboboxRef = useRef<WebUiCombobox>(null)
  const [selected, setSelected] = useState<string[]>(['a'])
  const [query, setQuery] = useState('')
  const labels: TokenSelectionAriaLabels = {
    clear: 'Clear all',
    removeToken: 'Remove {label}'
  }

  const comboboxEventName: WebUiEventName<WebUiCombobox> = 'input-value-change'
  consume(comboboxEventName)

  return (
    <>
      <web-ui-multi-select
        ref={multiSelectRef}
        value={selected}
        maxTags={2}
        clearable
        ariaLabels={labels}
        onChange={e => {
          const next: string[] = e.currentTarget.value
          setSelected(next)
        }}
        onopen-change={e => {
          const open: boolean = e.detail.open
          consume(open)
        }}
      >
        <web-ui-option value="a" label="Alpha" />
      </web-ui-multi-select>

      <web-ui-combobox
        ref={comboboxRef}
        value={selected}
        inputValue={query}
        filter="contains"
        filterSelected
        allowCustomValue
        clearable
        ariaLabels={labels}
        onChange={e => {
          const next: string[] = e.currentTarget.value
          setSelected(next)
        }}
        oninput-value-change={e => {
          const text: string = e.detail.value
          const host: WebUiCombobox = e.currentTarget
          setQuery(text)
          consume(host)
        }}
        onopen-change={e => {
          const open: boolean = e.detail.open
          consume(open)
        }}
      >
        <web-ui-option value="a" label="Alpha" />
      </web-ui-combobox>
    </>
  )
}
