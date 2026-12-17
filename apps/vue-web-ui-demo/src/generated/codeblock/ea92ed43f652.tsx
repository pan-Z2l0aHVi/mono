import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

const actions = [
  '新建文件',
  '新建文件夹',
  '重命名',
  '复制路径',
  '复制相对路径',
  '在访达中显示',
  '在终端中打开',
  '剪切',
  '复制',
  '粘贴',
  '格式化文档',
  '查找所有引用',
  '打开时间线',
  '删除'
]

export default function Demo() {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFile} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">快捷操作</span>
            <span className="text-xs text-(--wui-color-text-secondary)">右键展开 · 精简菜单</span>
          </div>
        </div>
        <web-ui-dropdown-item>重命名</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
        <web-ui-dropdown-item>删除</web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-context-menu className="w-full">
        <div className="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs">
          <web-ui-icon icon={lucideFolder} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-(--wui-color-text)">工作区目录</span>
            <span className="text-xs text-(--wui-color-text-secondary)">右键展开 · 超过 280px 滚动</span>
          </div>
        </div>
        {actions.map(action => (
          <web-ui-dropdown-item key={action}>{action}</web-ui-dropdown-item>
        ))}
      </web-ui-context-menu>
    </div>
  )
}
