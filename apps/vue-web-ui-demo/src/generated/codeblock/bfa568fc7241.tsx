import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useRef } from 'react'

export default function Demo() {
  const fieldRef = useRef<WebUiAutocomplete>(null)

  return (
    <div className="flex w-full max-w-full flex-col items-start gap-3">
      <web-ui-autocomplete
        ref={fieldRef}
        className="max-w-full"
        aria-label="多行自动完成"
        filter="none"
        trigger="click focus"
      >
        <web-ui-textarea
          slot="trigger"
          rows={3}
          className="max-w-full [--wui-textarea-width:320px]"
          aria-label="多行自动完成输入"
          placeholder="多行触发器：Enter 换行，Escape 或失焦关闭面板"
        ></web-ui-textarea>
        <web-ui-option value="bug" label="缺陷"></web-ui-option>
        <web-ui-option value="feature" label="需求"></web-ui-option>
      </web-ui-autocomplete>
      <web-ui-button onClick={() => fieldRef.current?.focus()}>聚焦 trigger</web-ui-button>
    </div>
  )
}
