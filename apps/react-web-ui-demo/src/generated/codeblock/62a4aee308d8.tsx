import type { WebUiDropdown } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { useRef } from 'react'

export default function Demo() {
  const menu = useRef<WebUiDropdown>(null)

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button variant="secondary" onClick={() => menu.current?.show()}>
          调用 show()
        </web-ui-button>
        <web-ui-button variant="secondary" onClick={() => menu.current?.hide()}>
          调用 hide()
        </web-ui-button>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <web-ui-dropdown ref={menu}>
          <web-ui-button slot="trigger" variant="secondary">
            命令式菜单
            <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
          </web-ui-button>
          <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
          <web-ui-dropdown-item submenu>
            更多
            <web-ui-dropdown-item value="archive">归档</web-ui-dropdown-item>
          </web-ui-dropdown-item>
        </web-ui-dropdown>

        <web-ui-dropdown disabled>
          <web-ui-button slot="trigger" variant="secondary">
            禁用菜单
            <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
          </web-ui-button>
          <web-ui-dropdown-item>无法打开</web-ui-dropdown-item>
        </web-ui-dropdown>
      </div>
    </div>
  )
}
