import {
  findDropdownItemFromEvent,
  navigateDropdownGridKeydown,
  THEME_ACCENT_PRESETS,
  type ThemeAccent,
  type ThemeAccentId
} from '@greypan/doc-demo-kit'
import type { WebUiDropdown } from '@greypan/web-ui'
import { lucideChevronDown, lucidePalette } from '@greypan/web-ui/icons'
import { type CSSProperties, useEffect, useRef, useState } from 'react'

const GRID_COLUMNS = 4

// 面板展开后会被迁入 <web-ui-theme> ShadowRoot 的 overlay 容器，文档层 Tailwind 类无法穿透；
// 将面板私有样式随网格容器一起迁入 ShadowRoot，动态色值通过 CSS 自定义属性传递。
const ACCENT_GRID_CSS = /* @wc-ignore */ `
[data-accent-grid] {
  display: grid;
  grid-template-columns: repeat(4, 34px);
  gap: 4px;
  padding: 4px;
}
[data-accent-grid] web-ui-dropdown-item {
  --wui-space-2: 0px;
  --wui-dropdown-item-height: 34px;
  position: relative;
  width: 34px;
  height: 34px;
}
[data-accent-grid] .accent-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
[data-accent-grid] .accent-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
}
[data-accent-grid] .accent-swatch {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  background-color: var(--swatch-color);
}
[data-accent-grid] web-ui-dropdown-item[data-selected] .accent-swatch {
  outline: 2px solid var(--swatch-color);
  outline-offset: 2px;
}
`

function getAccentLabel(id: ThemeAccentId, selected: boolean): string {
  switch (id) {
    case 'blue':
      return selected ? '蓝色（当前已选）' : '蓝色'
    case 'purple':
      return selected ? '紫色（当前已选）' : '紫色'
    case 'pink':
      return selected ? '粉色（当前已选）' : '粉色'
    case 'red':
      return selected ? '红色（当前已选）' : '红色'
    case 'orange':
      return selected ? '橙色（当前已选）' : '橙色'
    case 'yellow':
      return selected ? '黄色（当前已选）' : '黄色'
    case 'green':
      return selected ? '绿色（当前已选）' : '绿色'
    case 'gray':
      return selected ? '灰色（当前已选）' : '灰色'
  }
}

export interface AccentPickerProps {
  value: ThemeAccent
  onChange: (value: ThemeAccent) => void
}

export function AccentPicker({ value, onChange }: AccentPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<WebUiDropdown | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)

  // web-ui-dropdown 打开时会把网格 DOM 物理迁入 <web-ui-theme> ShadowRoot 的 overlay 容器；
  // React 19 合成事件委托在 ShadowRoot 之外会因 retargeting 失效，必须直接绑定原生监听器。
  useEffect(() => {
    const grid = gridRef.current
    if (!grid) return

    const handleClick = (event: Event) => {
      const item = findDropdownItemFromEvent(event)
      const next = item?.dataset.accent as ThemeAccent | undefined
      if (!next) return
      onChange(next)
      dropdownRef.current?.hide()
    }

    const handleKeydown = (event: KeyboardEvent) => {
      navigateDropdownGridKeydown(event, grid, GRID_COLUMNS)
    }

    grid.addEventListener('click', handleClick)
    grid.addEventListener('keydown', handleKeydown, true)
    return () => {
      grid.removeEventListener('click', handleClick)
      grid.removeEventListener('keydown', handleKeydown, true)
    }
  }, [onChange])

  return (
    <web-ui-dropdown
      ref={dropdownRef}
      placement="bottom-end"
      className="[--wui-overlay-min-width:0px]"
      onopen-change={(event: CustomEvent<{ open: boolean }>) => {
        setIsOpen(Boolean(event.detail?.open))
      }}
    >
      <web-ui-button
        slot="trigger"
        aria-label="全局强调色"
        className="[--wui-button-px:12px] mobile:[--wui-button-px:5px]"
      >
        <span className="flex items-center gap-2 mobile:gap-0.5">
          <web-ui-icon
            icon={lucidePalette}
            size={18}
            color="var(--wui-color-accent)"
            aria-hidden="true"
            className="shrink-0"
          ></web-ui-icon>
          <web-ui-icon
            icon={lucideChevronDown}
            size={16}
            aria-hidden="true"
            className={
              'text-(--wui-color-text-secondary) transition-transform duration-(--wui-duration-trigger,150ms) ease-(--wui-ease-standard,ease)' +
              (isOpen ? ' rotate-180' : '')
            }
          ></web-ui-icon>
        </span>
      </web-ui-button>

      <div ref={gridRef} data-accent-grid="">
        {/* oxlint-disable-next-line shadcn/no-inline-styles -- 面板迁入 web-ui-theme ShadowRoot，文档层 Tailwind 无法穿透 */}
        <style>{ACCENT_GRID_CSS}</style>
        {THEME_ACCENT_PRESETS.map(preset => {
          const isSelected = preset.value === value
          return (
            <web-ui-dropdown-item
              key={preset.id}
              data-accent={preset.value}
              data-selected={isSelected ? '' : undefined}
              style={{ '--swatch-color': preset.value } as CSSProperties}
            >
              <span className="accent-sr-only">{getAccentLabel(preset.id, isSelected)}</span>
              <span aria-hidden="true" className="accent-cell">
                <span className="accent-swatch" />
              </span>
            </web-ui-dropdown-item>
          )
        })}
      </div>
    </web-ui-dropdown>
  )
}
