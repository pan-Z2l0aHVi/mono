import { useState } from 'react'

export default function Demo() {
  const [tags, setTags] = useState<string[]>(['design'])

  return (
    <web-ui-combobox
      aria-label="Tags"
      className="[--wui-input-width:260px]"
      value={tags}
      filter-selected
      clearable
      onChange={event => setTags(event.currentTarget.value)}
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
    </web-ui-combobox>
  )
}
