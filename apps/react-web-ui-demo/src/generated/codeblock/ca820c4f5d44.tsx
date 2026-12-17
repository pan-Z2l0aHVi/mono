import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [disabled, setDisabled] = useState(true)

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <web-ui-checkbox checked={disabled} onChange={event => setDisabled(event.currentTarget.checked)}>
        Disable the trigger of the first one
      </web-ui-checkbox>

      <web-ui-collapse disabled={disabled}>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Disabled with the checkbox</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            Uncheck to expand; once checked it does not react to clicks, but the content of this one was not expanded to
            begin with.
          </div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse open disabled>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Expanded and disabled</span>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            className="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
          ></web-ui-icon>
        </button>
        <div slot="content">
          <div className="p-3 text-sm">
            Disabling does not collapse expanded content: this one stays visible and trigger clicks have no effect.
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
