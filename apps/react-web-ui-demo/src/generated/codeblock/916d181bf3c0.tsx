import { lucideSearch, lucideUser } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [selected, setSelected] = useState<string[]>(['juan'])
  const [query, setQuery] = useState('')

  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-combobox
        aria-label="Search team and topics"
        className="[--wui-input-width:280px]"
        value={selected}
        input-value={query}
        placeholder="Search or add..."
        clearable
        allow-custom-value
        onChange={event => setSelected(event.currentTarget.value)}
        oninput-value-change={event => setQuery(event.detail.value)}
      >
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
        <web-ui-option value="juan" label="Juan Chavez">
          <web-ui-icon slot="prefix" icon={lucideUser}></web-ui-icon>
        </web-ui-option>
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="eng" label="Engineering"></web-ui-option>
      </web-ui-combobox>
      <output className="text-sm text-(--wui-color-text-secondary)">
        Tokens: {selected.join(', ') || '(empty)'} · Query: {query || '(empty)'}
      </output>
    </div>
  )
}
