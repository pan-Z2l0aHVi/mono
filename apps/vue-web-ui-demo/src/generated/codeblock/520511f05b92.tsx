import { lucideFileText, lucideFolder, lucidePencil } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-context-menu className="w-full max-w-sm" long-press long-press-delay={600}>
      <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3.5 shadow-xs">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)">
          <web-ui-icon icon={lucideFileText} size={18}></web-ui-icon>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-(--wui-color-text)">季度复盘笔记.md</span>
          <span className="text-xs text-(--wui-color-text-secondary)">触屏长按 600 ms 或鼠标右键打开</span>
        </div>
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucidePencil}></web-ui-icon>重命名
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideFolder}></web-ui-icon>移动到文件夹
      </web-ui-dropdown-item>
    </web-ui-context-menu>
  )
}
