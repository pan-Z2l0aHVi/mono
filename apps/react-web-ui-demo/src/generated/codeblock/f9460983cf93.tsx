import { useState } from 'react'

export default function Demo() {
  const [glassVal, setGlassVal] = useState<string[]>(['vue'])
  const [secondaryVal, setSecondaryVal] = useState<string[]>(['react'])
  const [ghostVal, setGhostVal] = useState<string[]>(['lit'])

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-multi-select
        aria-label="Glass variant"
        value={glassVal}
        onChange={event => setGlassVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        aria-label="Secondary variant"
        variant="secondary"
        value={secondaryVal}
        onChange={event => setSecondaryVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        aria-label="Ghost variant"
        variant="ghost"
        value={ghostVal}
        onChange={event => setGhostVal(event.currentTarget.value)}
      >
        <web-ui-option value="vue" label="Vue"></web-ui-option>
        <web-ui-option value="react" label="React"></web-ui-option>
        <web-ui-option value="lit" label="Lit"></web-ui-option>
      </web-ui-multi-select>
    </div>
  )
}
