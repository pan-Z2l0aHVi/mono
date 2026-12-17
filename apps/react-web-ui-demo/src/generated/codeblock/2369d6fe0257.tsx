import { lucideChevronDown } from '@greypan/web-ui/icons'

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          点击菜单
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      </web-ui-dropdown>
      <web-ui-dropdown trigger="hover focus">
        <web-ui-button slot="trigger" variant="secondary">
          悬停或聚焦
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item>编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item>复制</web-ui-dropdown-item>
      </web-ui-dropdown>
    </div>
  )
}
