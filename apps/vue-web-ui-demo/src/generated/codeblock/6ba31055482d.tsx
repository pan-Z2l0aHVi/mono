import { useState } from 'react'

export default function Demo() {
  const [disabled, setDisabled] = useState(false)
  const [last, setLast] = useState('—')

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-context-menu
        className="w-full"
        disabled={disabled}
        onopen-change={event => setLast(event.detail.open ? 'true' : 'false')}
      >
        <div className="flex items-center justify-between rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3.5 text-sm text-(--wui-color-text)">
          <span>{disabled ? 'Menu disabled — right-click is suppressed' : 'Right-click this card'}</span>
        </div>
        <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      </web-ui-context-menu>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => setDisabled(value => !value)}>
          {disabled ? 'Enable menu' : 'Disable menu'}
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {last}</output>
      </div>
    </div>
  )
}
