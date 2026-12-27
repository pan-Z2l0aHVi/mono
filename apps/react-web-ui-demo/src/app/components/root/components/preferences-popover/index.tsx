import { THEME_ACCENT_PRESETS, type ThemeAccent, type ThemeAccentId, type ThemeMotion } from '@greypan/doc-demo-kit'
import { lucideCheck, lucideSlidersHorizontal } from '@greypan/icons/lucide'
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

      <div className="w-[324px] max-w-full">
        <p className="mx-3.5 mt-0.5 mb-1.5 text-xs text-(--wui-color-text-secondary)">显示</p>
        <div className="rounded-[18px] bg-(--wui-color-surface)">
          <fieldset className="relative m-0 flex items-center gap-3 border-0 px-4 py-3">
            <legend className="sr-only">强调色</legend>
            <span aria-hidden="true" className="w-12 shrink-0 whitespace-nowrap text-sm text-(--wui-color-text)">
              强调色
            </span>
            <div data-accent-grid="" className="grid min-w-0 flex-1 grid-cols-8 items-center justify-items-center">
              {THEME_ACCENT_PRESETS.map(preset => {
                const isSelected = preset.value === accent
                const label = getAccentName(preset.id)
                return (
                  <label
                    key={preset.id}
                    title={label}
                    className="relative flex size-6 cursor-default items-center justify-center rounded-full"
                  >
                    <input
                      type="radio"
                      name="demo-header-accent"
                      className="peer sr-only"
                      value={preset.value}
                      checked={isSelected}
                      aria-label={label}
                      onChange={() => onAccentChange(preset.value)}
                    />
                    <span
                      data-accent-swatch=""
                      aria-hidden="true"
                      className="flex size-5 items-center justify-center rounded-full bg-(--swatch-bg) text-(--swatch-fg) transition-transform duration-150 ease-out peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--wui-color-accent) peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-(--wui-color-accent)"
                      style={{ '--swatch-bg': preset.value, '--swatch-fg': preset.onAccent } as CSSProperties}
                    >
                      {isSelected ? <web-ui-icon icon={lucideCheck} size={11} aria-hidden="true"></web-ui-icon> : null}
                    </span>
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
                className="[--wui-segmented-trigger-px:6px]"
                onChange={handleMotionChange}
              >
                <web-ui-segmented-trigger value="system">系统</web-ui-segmented-trigger>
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
