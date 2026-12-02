import { useState } from 'react'

export default function Demo() {
  const [view, setView] = useState('list')
  const [lockedView] = useState('list')

  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">单项 disabled</span>
        <web-ui-segmented value={view} aria-label="单项禁用视图" onInput={event => setView(event.currentTarget.value)}>
          <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="grid" disabled>
            网格
          </web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="board">看板</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">选中值：{view}</output>
      </div>

      <div className="flex flex-col items-start gap-3">
        <span className="text-sm text-(--wui-color-text-secondary)">组级 disabled</span>
        <web-ui-segmented disabled aria-label="整组禁用视图" value={lockedView}>
          <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="grid">网格</web-ui-segmented-trigger>
          <web-ui-segmented-trigger value="board">看板</web-ui-segmented-trigger>
        </web-ui-segmented>
        <output className="text-sm text-(--wui-color-text-secondary)">选中值：{lockedView}（不可切换）</output>
      </div>
    </div>
  )
}
