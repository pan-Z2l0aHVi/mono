import { lucideSearch } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-col items-start gap-3">
      <web-ui-input variant="glass" placeholder="Glass (default)"></web-ui-input>
      <web-ui-input variant="secondary" placeholder="Secondary filled"></web-ui-input>
      <web-ui-input variant="ghost" placeholder="Ghost borderless"></web-ui-input>
      <web-ui-input variant="secondary" aria-label="Search" placeholder="Secondary with an icon">
        <web-ui-icon slot="prefix" icon={lucideSearch}></web-ui-icon>
      </web-ui-input>
    </div>
  )
}
