import { THEME_ACCENT_PRESETS, type ThemeAccent, type ThemeAccentId, type ThemeMotion } from '@greypan/doc-demo-kit'
import { lucideSlidersHorizontal } from '@greypan/icons/lucide'
import type { WebUiPopover, WebUiSegmented } from '@greypan/web-ui'
import { type CSSProperties, type Ref, useImperativeHandle, useRef } from 'react'

function getAccentName(id: ThemeAccentId): string {
  switch (id) {
    case 'blue':
      return '蓝色'
    case 'purple':
      return '紫色'
    case 'pink':
      return '粉色'
    case 'red':
      return '红色'
    case 'orange':
      return '橙色'
    case 'yellow':
      return '黄色'
    case 'green':
      return '绿色'
    case 'gray':
      return '灰色'
  }
}

export interface PreferencesPopoverHandle {
  hide: () => void
}

export interface PreferencesPopoverProps {
  ref?: Ref<PreferencesPopoverHandle>
  accent: ThemeAccent
  motion: ThemeMotion
  onAccentChange: (value: ThemeAccent) => void
  onMotionChange: (value: ThemeMotion) => void
}

export function PreferencesPopover({ ref, accent, motion, onAccentChange, onMotionChange }: PreferencesPopoverProps) {
  const popoverRef = useRef<WebUiPopover | null>(null)

  useImperativeHandle(ref, () => ({
    hide: () => {
      popoverRef.current?.hide()
    }
  }))

  const activePreset = THEME_ACCENT_PRESETS.find(preset => preset.value === accent) ?? THEME_ACCENT_PRESETS[0]
  const currentAccentAriaLabel = `当前强调色：${getAccentName(activePreset.id)}`

  const handleMotionChange = (event: React.ChangeEvent<WebUiSegmented>) => {
    const next = event.currentTarget.value
    if (next === 'system' || next === 'full' || next === 'reduced') {
      onMotionChange(next)
    }
  }

  return (
    <web-ui-popover
      ref={popoverRef}
      data-preferences-popover=""
      placement="bottom-end"
      aria-label="界面偏好"
      className="[--wui-popover-padding:10px] [--wui-radius-menu:var(--wui-radius-overlay,28px)] [--wui-color-surface-menu:var(--wui-color-surface-overlay)]"
    >
      <web-ui-badge
        slot="trigger"
        dot
        placement="bottom-right"
        offset-x="-5"
        offset-y="-5"
        aria-label={currentAccentAriaLabel}
        className="[--wui-badge-bg:var(--wui-color-accent)]"
      >
        <web-ui-button icon aria-label="界面偏好">
          <web-ui-icon icon={lucideSlidersHorizontal} size={18} aria-hidden="true"></web-ui-icon>
        </web-ui-button>
      </web-ui-badge>

      <div className="w-[352px] max-w-full">
        <p className="mx-3.5 mt-0.5 mb-1.5 text-xs text-(--wui-color-text-secondary)">显示</p>
        <div className="rounded-[18px] bg-(--wui-color-surface)">
          <fieldset className="relative m-0 flex items-center gap-3 border-0 px-4 py-3">
            <legend className="sr-only">强调色</legend>
            <span aria-hidden="true" className="w-12 shrink-0 whitespace-nowrap text-sm text-(--wui-color-text)">
              强调色
            </span>
            <div data-accent-grid="" className="flex min-w-0 flex-1 items-center justify-between">
              {THEME_ACCENT_PRESETS.map(preset => {
                const isSelected = preset.value === accent
                const label = getAccentName(preset.id)
                return (
                  <label
                    key={preset.id}
                    title={label}
                    className="relative grid size-5 shrink-0 cursor-default place-items-center"
                  >
                    <input
                      type="radio"
                      name="demo-header-accent"
                      className="peer absolute -inset-1 cursor-default opacity-0"
                      value={preset.value}
                      checked={isSelected}
                      aria-label={label}
                      onChange={() => onAccentChange(preset.value)}
                    />
                    <span
                      data-accent-swatch=""
                      aria-hidden="true"
                      className="size-5 rounded-full bg-(--swatch-bg) peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-(--wui-color-accent) peer-focus-visible:ring-3 peer-focus-visible:ring-(--wui-color-focus-ring) peer-focus-visible:ring-offset-4"
                      style={{ '--swatch-bg': preset.value } as CSSProperties}
                    />
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className="relative flex items-center gap-3 px-4 py-3 not-first:before:pointer-events-none not-first:before:absolute not-first:before:inset-x-4 not-first:before:top-0 not-first:before:h-px not-first:before:bg-(--wui-color-border) not-first:before:content-['']">
            <span className="w-12 shrink-0 whitespace-nowrap text-sm text-(--wui-color-text)">动效</span>
            <div className="min-w-0 flex-1">
              <web-ui-segmented
                full
                variant="raised"
                value={motion}
                aria-label="动效"
                className="[--wui-segmented-trigger-flex:1_1_auto] [--wui-segmented-trigger-px:6px]"
                onChange={handleMotionChange}
              >
                <web-ui-segmented-trigger value="system">跟随系统</web-ui-segmented-trigger>
                <web-ui-segmented-trigger value="full">完整</web-ui-segmented-trigger>
                <web-ui-segmented-trigger value="reduced">减弱</web-ui-segmented-trigger>
              </web-ui-segmented>
            </div>
          </div>
        </div>
      </div>
    </web-ui-popover>
  )
}
