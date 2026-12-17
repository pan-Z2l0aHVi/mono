import { radixIconsPanelLeftMinimized } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-4">
      <web-ui-collapse horizontal className="flex max-w-full items-center gap-2">
        <button
          type="button"
          className="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
        >
          <web-ui-icon icon={radixIconsPanelLeftMinimized} size={14}></web-ui-icon>
          展开侧栏
        </button>
        <div slot="content" className="min-w-0">
          <div className="w-64 whitespace-nowrap p-3 text-sm">内容区沿宽度展开，trigger 留在同一行。</div>
        </div>
      </web-ui-collapse>

      <web-ui-collapse horizontal peek="120px" className="flex max-w-full items-center gap-2">
        <button
          type="button"
          className="inline-flex flex-none cursor-pointer items-center gap-2 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-2.5 text-sm font-medium text-(--wui-color-text) transition-colors hover:bg-(--wui-color-surface-control)"
        >
          水平 peek
        </button>
        <div slot="content" className="min-w-0">
          <div className="w-64 whitespace-nowrap p-3 text-sm">关闭时沿宽度露出 120px，渐隐带在右边缘。</div>
        </div>
      </web-ui-collapse>
    </div>
  )
}
