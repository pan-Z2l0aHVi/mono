import { useState } from 'react'

export default function Demo() {
  const [tags, setTags] = useState<string[]>(['design', 'frontend', 'a11y'])

  return (
    <web-ui-multi-select
      aria-label="Custom styled tags"
      className="[--wui-input-width:260px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
      value={tags}
      max-tags={2}
      clearable
      onChange={event => setTags(event.currentTarget.value)}
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
      <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
    </web-ui-multi-select>
  )
}
