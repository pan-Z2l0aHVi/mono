import { useState } from 'react'

export default function Demo() {
  const [secondaryVal, setSecondaryVal] = useState<string[]>(['design'])
  const [ghostVal, setGhostVal] = useState<string[]>(['frontend'])

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-combobox
        aria-label="Secondary variant"
        variant="secondary"
        value={secondaryVal}
        onChange={event => setSecondaryVal(event.currentTarget.value)}
      >
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox
        aria-label="Ghost variant"
        variant="ghost"
        value={ghostVal}
        onChange={event => setGhostVal(event.currentTarget.value)}
      >
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox aria-label="Readonly example" value={['design', 'frontend']} readonly>
        <web-ui-option value="design" label="Design"></web-ui-option>
        <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox aria-label="Disabled example" value={['design']} disabled>
        <web-ui-option value="design" label="Design"></web-ui-option>
      </web-ui-combobox>
    </div>
  )
}
