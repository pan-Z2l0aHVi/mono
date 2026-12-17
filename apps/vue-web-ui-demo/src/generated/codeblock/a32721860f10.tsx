import { lucideCopy, lucideLink, lucideRedo2, lucideTrash2, lucideUndo2 } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="inline-flex items-center gap-1 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-1.5 shadow-xs">
      <web-ui-tooltip content="撤销 (⌘Z)">
        <web-ui-button icon size="32" variant="ghost" aria-label="撤销">
          <web-ui-icon icon={lucideUndo2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="重做 (⇧⌘Z)">
        <web-ui-button icon size="32" variant="ghost" aria-label="重做">
          <web-ui-icon icon={lucideRedo2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <div className="mx-1 h-4 w-px bg-(--wui-color-border)"></div>
      <web-ui-tooltip content="复制所选内容 (⌘C)">
        <web-ui-button icon size="32" variant="ghost" aria-label="复制">
          <web-ui-icon icon={lucideCopy} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="复制链接">
        <web-ui-button icon size="32" variant="ghost" aria-label="复制链接">
          <web-ui-icon icon={lucideLink} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip content="移到废纸篓 (⌫)">
        <web-ui-button icon size="32" variant="ghost" aria-label="删除">
          <web-ui-icon icon={lucideTrash2} size={16}></web-ui-icon>
        </web-ui-button>
      </web-ui-tooltip>
    </div>
  )
}
