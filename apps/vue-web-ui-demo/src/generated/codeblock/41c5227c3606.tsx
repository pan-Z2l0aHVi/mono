import {
  lucideClipboardPaste,
  lucideCopy,
  lucideDownload,
  lucideImage,
  lucidePencil,
  lucideTrash2
} from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <web-ui-context-menu className="w-full max-w-xs">
      <div className="flex flex-col gap-2.5 rounded-[20px] border border-(--wui-color-border) bg-(--wui-color-surface) p-2 shadow-xs transition-colors hover:bg-(--wui-color-state-layer-hover)">
        <div className="flex h-32 w-full items-center justify-center rounded-xl bg-linear-to-br from-[#6366f1]/15 via-[#8b5cf6]/15 to-[#ec4899]/15 text-(--wui-color-accent)">
          <web-ui-icon icon={lucideImage} size={32}></web-ui-icon>
        </div>
        <div className="flex flex-col gap-0.5 px-1.5 pb-1">
          <span className="text-sm font-medium text-(--wui-color-text)">Design System Cover.png</span>
          <span className="text-xs text-(--wui-color-text-secondary)">
            3840 × 2160 · 4.2 MB · Right-click for actions
          </span>
        </div>
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideCopy}></web-ui-icon>Copy
        <span slot="suffix" className="opacity-40">
          ⌘C
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideClipboardPaste}></web-ui-icon>Duplicate
        <span slot="suffix" className="opacity-40">
          ⌘D
        </span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucidePencil}></web-ui-icon>Rename
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" size={14} icon={lucideDownload}></web-ui-icon>Download
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item disabled>
        <web-ui-icon slot="prefix" size={14} icon={lucideTrash2}></web-ui-icon>Delete
        <span slot="suffix" className="opacity-40">
          ⌫
        </span>
      </web-ui-dropdown-item>
    </web-ui-context-menu>
  )
}
