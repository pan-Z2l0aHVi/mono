import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiAutocomplete>(null)

  return (
    <div className="flex w-full max-w-full flex-col items-start gap-3">
      <web-ui-autocomplete
        ref={fieldRef}
        className="max-w-full"
        aria-label="Multiline autocomplete"
        filter="none"
        trigger="click focus"
      >
        <web-ui-textarea
          slot="trigger"
          rows={3}
          className="max-w-full [--wui-textarea-width:320px]"
          aria-label="Multiline autocomplete input"
          placeholder="Multiline trigger: Enter inserts a newline, Escape or blur (with `focus` enabled) closes the panel"
        ></web-ui-textarea>
        <web-ui-option value="bug" label="Bug"></web-ui-option>
        <web-ui-option value="feature" label="Feature"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-button onClick={() => fieldRef.current?.focus()}>Focus the trigger</web-ui-button>
    </div>
  )
}
