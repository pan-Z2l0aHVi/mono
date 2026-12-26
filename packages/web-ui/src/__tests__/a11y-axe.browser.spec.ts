import '@/components/autocomplete'
import '@/components/avatar'
import '@/components/back-top'
import '@/components/badge'
import '@/components/button'
import '@/components/button-group'
import '@/components/checkbox'
import '@/components/checkbox-group'
import '@/components/collapse'
import '@/components/combobox'
import '@/components/context-menu'
import '@/components/dialog'
import '@/components/drawer'
import '@/components/dropdown'
import '@/components/dropdown-divider'
import '@/components/dropdown-header'
import '@/components/dropdown-item'
import '@/components/editable-text'
import '@/components/empty'
import '@/components/grouped-text'
import '@/components/icon'
import '@/components/input'
import '@/components/input-number'
import '@/components/layout'
import '@/components/middle-ellipsis'
import '@/components/multi-select'
import '@/components/option'
import '@/components/popover'
import '@/components/progress'
import '@/components/progress-circle'
import '@/components/radio'
import '@/components/radio-group'
import '@/components/segmented'
import '@/components/segmented-trigger'
import '@/components/select'
import '@/components/slider'
import '@/components/svg-draw-lines'
import '@/components/switch'
import '@/components/textarea'
import '@/components/theme'
import '@/components/tooltip'

import { lucideUser } from '@greypan/icons/lucide'
import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiAutocomplete } from '@/components/autocomplete'
import type { WebUiBackTop } from '@/components/back-top'
import type { WebUiCollapse } from '@/components/collapse'
import type { WebUiCombobox } from '@/components/combobox'
import type { WebUiContextMenu } from '@/components/context-menu'
import type { WebUiDialog } from '@/components/dialog'
import type { WebUiDrawer } from '@/components/drawer'
import type { WebUiDropdown } from '@/components/dropdown'
import type { WebUiEditableText } from '@/components/editable-text'
import type { WebUiIcon } from '@/components/icon'
import { imagePreview } from '@/components/image-preview'
import type { WebUiMiddleEllipsis } from '@/components/middle-ellipsis'
import type { WebUiMultiSelect } from '@/components/multi-select'
import type { WebUiPopover } from '@/components/popover'
import type { WebUiSelect } from '@/components/select'
import { WebUiSpinner } from '@/components/spinner'
import type { WebUiTheme } from '@/components/theme'
import { toast } from '@/components/toast'
import type { WebUiTooltip } from '@/components/tooltip'

const SAMPLE_SVG_DATA_URI =
  'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2240%22%20height%3D%2240%22%3E%3C%2Fsvg%3E'

// `shake` 为纯动画工具函数（不创建任何 DOM 节点），无需纳入 axe-core DOM 扫描。

afterEach(() => {
  WebUiSpinner.hide()
  toast._reset()
  document.body.replaceChildren()
})

async function mountTheme(): Promise<WebUiTheme> {
  const theme = document.createElement('web-ui-theme')
  theme.appearance = 'light'
  theme.motion = 'reduced'
  document.body.append(theme)
  await theme.updateComplete
  return theme
}

async function waitForFrame(): Promise<void> {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
}

describe('web-ui axe-core 自动化无障碍冒烟（浏览器）', () => {
  // 覆盖：button, checkbox, checkbox-group, radio, radio-group, switch, slider, input, select, option, progress, progress-circle, theme
  it('基础表单与交互控件零违规', async () => {
    const theme = await mountTheme()
    theme.innerHTML = `
      <web-ui-button>Submit</web-ui-button>
      <web-ui-checkbox value="agree">Agree</web-ui-checkbox>
      <web-ui-checkbox-group aria-label="Fruits" required>
        <web-ui-checkbox value="apple">Apple</web-ui-checkbox>
        <web-ui-checkbox value="banana">Banana</web-ui-checkbox>
      </web-ui-checkbox-group>
      <web-ui-radio-group aria-label="Plan">
        <web-ui-radio value="basic">Basic</web-ui-radio>
        <web-ui-radio value="pro">Pro</web-ui-radio>
      </web-ui-radio-group>
      <web-ui-switch>Enable notifications</web-ui-switch>
      <web-ui-slider aria-label="Volume" value="40"></web-ui-slider>
      <web-ui-input aria-label="Username" placeholder="Enter name"></web-ui-input>
      <web-ui-select aria-label="Region" placeholder="Choose region">
        <web-ui-option value="us">US</web-ui-option>
        <web-ui-option value="eu">EU</web-ui-option>
      </web-ui-select>
      <web-ui-progress value="60"></web-ui-progress>
      <web-ui-progress-circle value="60" show-value></web-ui-progress-circle>
    `
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()

    // 补强 select 打开态
    const select = theme.querySelector('web-ui-select') as WebUiSelect
    select.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    select.open = false
  })

  // 覆盖：layout, segmented, segmented-trigger
  it('Segmented 与 Layout 结构组件零违规', async () => {
    const theme = await mountTheme()
    theme.innerHTML = `
      <web-ui-layout sidebar-resizable>
        <div slot="sidebar"><a href="#overview">Overview</a></div>
        <div slot="header"><span>Header</span></div>
        <div>
          <web-ui-segmented aria-label="View mode" value="one">
            <web-ui-segmented-trigger value="one">One</web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="two">Two</web-ui-segmented-trigger>
          </web-ui-segmented>
        </div>
      </web-ui-layout>
    `
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
  })

  // 覆盖：dialog, drawer, image-preview
  it('Dialog、Drawer 与 ImagePreview 打开态零违规', async () => {
    const theme = await mountTheme()

    const dialog = document.createElement('web-ui-dialog') as WebUiDialog
    dialog.open = true
    dialog.innerHTML = '<span slot="title">Confirm action</span><p>Are you sure?</p>'
    theme.append(dialog)
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    dialog.open = false
    await dialog.updateComplete
    dialog.remove()

    const drawer = document.createElement('web-ui-drawer') as WebUiDrawer
    drawer.open = true
    drawer.innerHTML = '<span slot="title">Details</span><p>Drawer body</p>'
    theme.append(drawer)
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    drawer.open = false
    await drawer.updateComplete
    drawer.remove()

    const preview = imagePreview({
      images: [
        {
          src: SAMPLE_SVG_DATA_URI,
          alt: 'Sample preview'
        }
      ],
      container: theme,
      nav: true,
      toolbar: true,
      closable: true
    })
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    preview.close()
    await preview.closed
  })

  // 覆盖：textarea, input-number, editable-text, autocomplete, combobox, multi-select
  it('扩展输入与选择控件（静默态与打开/编辑态）零违规', async () => {
    const theme = await mountTheme()
    theme.innerHTML = `
      <web-ui-textarea aria-label="Bio" value="Hello" clearable></web-ui-textarea>
      <web-ui-input-number aria-label="Quantity" value="5" min="0" max="10"></web-ui-input-number>
      <web-ui-input-number aria-label="Minimum" value="0" min="0" max="10"></web-ui-input-number>
      <web-ui-editable-text aria-label="Title" value="Document"></web-ui-editable-text>
      <web-ui-autocomplete aria-label="Framework" placeholder="Search framework" clearable>
        <web-ui-option value="vue">Vue</web-ui-option>
        <web-ui-option value="react">React</web-ui-option>
      </web-ui-autocomplete>
      <web-ui-combobox aria-label="Tags">
        <web-ui-option value="a11y">A11y</web-ui-option>
        <web-ui-option value="ui">UI</web-ui-option>
      </web-ui-combobox>
      <web-ui-multi-select aria-label="Skills" placeholder="Pick skills" clearable>
        <web-ui-option value="ts">TypeScript</web-ui-option>
        <web-ui-option value="css">CSS</web-ui-option>
      </web-ui-multi-select>
    `
    const combobox = theme.querySelector('web-ui-combobox') as WebUiCombobox
    combobox.value = ['a11y']
    const multiSelect = theme.querySelector('web-ui-multi-select') as WebUiMultiSelect
    multiSelect.value = ['ts']

    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()

    // editable-text 编辑态
    const editable = theme.querySelector('web-ui-editable-text') as WebUiEditableText
    editable.focus()
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()

    // autocomplete 打开态（匹配态与空过滤态）
    const autocomplete = theme.querySelector('web-ui-autocomplete') as WebUiAutocomplete
    autocomplete.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    autocomplete.value = 'zzz-no-match'
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    autocomplete.value = ''
    autocomplete.open = false

    // combobox 打开态
    combobox.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    combobox.open = false

    // multi-select 打开态
    multiSelect.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    multiSelect.open = false
  })

  // 覆盖：dropdown, dropdown-item, dropdown-header, dropdown-divider, context-menu, popover, tooltip
  it('浮层菜单与提示组件（关闭态、打开态与 portal 态）零违规', async () => {
    const theme = await mountTheme()
    theme.innerHTML = `
      <web-ui-dropdown>
        <web-ui-button slot="trigger">Actions</web-ui-button>
        <web-ui-dropdown-header>Section</web-ui-dropdown-header>
        <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
        <web-ui-dropdown-divider></web-ui-dropdown-divider>
        <web-ui-dropdown-item value="delete" disabled>Delete</web-ui-dropdown-item>
      </web-ui-dropdown>
      <web-ui-popover>
        <web-ui-button slot="trigger">Info</web-ui-button>
        <p>Popover details</p>
      </web-ui-popover>
      <web-ui-popover portal aria-label="Portal info">
        <web-ui-button slot="trigger">Portal Info</web-ui-button>
        <p>Portal popover details</p>
      </web-ui-popover>
      <web-ui-tooltip content="Helpful hint">
        <web-ui-button>Hover me</web-ui-button>
      </web-ui-tooltip>
      <web-ui-context-menu>
        <div>Right click area</div>
        <web-ui-dropdown-header>Context</web-ui-dropdown-header>
        <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
        <web-ui-dropdown-divider></web-ui-dropdown-divider>
        <web-ui-dropdown-item value="paste">Paste</web-ui-dropdown-item>
      </web-ui-context-menu>
    `
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()

    const dropdown = theme.querySelector('web-ui-dropdown') as WebUiDropdown
    dropdown.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    dropdown.open = false

    const popovers = theme.querySelectorAll('web-ui-popover') as NodeListOf<WebUiPopover>
    const localPopover = popovers[0]!
    localPopover.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    localPopover.open = false

    const portalPopover = popovers[1]!
    portalPopover.open = true
    await flushWebComponents(document.body)
    await waitForFrame()
    await expect(assertNoA11yViolations(document.body, { profile: 'component' })).resolves.toBeUndefined()
    portalPopover.open = false

    const tooltip = theme.querySelector('web-ui-tooltip') as WebUiTooltip
    tooltip.open = true
    await flushWebComponents(theme)
    await waitForFrame()
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    tooltip.open = false

    const contextMenu = theme.querySelector('web-ui-context-menu') as WebUiContextMenu
    contextMenu.openAt(80, 80)
    await flushWebComponents(document.body)
    await waitForFrame()
    await expect(assertNoA11yViolations(document.body, { profile: 'component' })).resolves.toBeUndefined()
    contextMenu.close()
  })

  // 覆盖：collapse, avatar, badge, button-group, empty, back-top, grouped-text, icon, middle-ellipsis
  it('折叠与内容展示组件零违规', async () => {
    const theme = await mountTheme()
    theme.innerHTML = `
      <web-ui-collapse>
        <web-ui-button>Toggle details</web-ui-button>
        <div slot="content"><p>Expanded content</p></div>
      </web-ui-collapse>
      <web-ui-collapse keep-mounted peek="24">
        <web-ui-button>Toggle preview</web-ui-button>
        <div slot="content"><p>Peeked collapsible content</p></div>
      </web-ui-collapse>
      <web-ui-avatar></web-ui-avatar>
      <web-ui-avatar name="Jane Doe"></web-ui-avatar>
      <web-ui-avatar src="${SAMPLE_SVG_DATA_URI}" alt="User portrait"></web-ui-avatar>
      <web-ui-avatar src="${SAMPLE_SVG_DATA_URI}" name="Jane Doe"></web-ui-avatar>
      <web-ui-badge count="5"><web-ui-button>Inbox</web-ui-button></web-ui-badge>
      <web-ui-badge count="120" max="99"><web-ui-button>Overflow</web-ui-button></web-ui-badge>
      <web-ui-badge count="0" show-zero><web-ui-button>Zero</web-ui-button></web-ui-badge>
      <web-ui-badge dot><web-ui-button>Alerts</web-ui-button></web-ui-badge>
      <web-ui-button-group>
        <web-ui-button>Left</web-ui-button>
        <web-ui-button>Right</web-ui-button>
      </web-ui-button-group>
      <web-ui-button-group orientation="vertical">
        <web-ui-button>Top</web-ui-button>
        <web-ui-button>Bottom</web-ui-button>
      </web-ui-button-group>
      <web-ui-empty title="No data" description="Try another query">
        <web-ui-button slot="action">Retry</web-ui-button>
      </web-ui-empty>
      <web-ui-back-top></web-ui-back-top>
      <web-ui-back-top><span>Top</span></web-ui-back-top>
      <web-ui-grouped-text value="4111111111111111" groups="card" separator="-"></web-ui-grouped-text>
      <web-ui-icon></web-ui-icon>
      <div style="width: 80px">
        <web-ui-middle-ellipsis text="very-long-filename-for-middle-ellipsis-verification.txt"></web-ui-middle-ellipsis>
      </div>
    `

    const icon = theme.querySelector('web-ui-icon') as WebUiIcon
    icon.icon = lucideUser

    const backTops = theme.querySelectorAll('web-ui-back-top') as NodeListOf<WebUiBackTop>
    for (const bt of backTops) {
      bt.visible = true
    }

    await flushWebComponents(theme)
    await waitForFrame()

    const ellipsis = theme.querySelector('web-ui-middle-ellipsis') as WebUiMiddleEllipsis
    await expect.poll(() => ellipsis.shadowRoot?.querySelector('.text')?.textContent ?? '').toContain('…')

    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()

    const collapse = theme.querySelector('web-ui-collapse') as WebUiCollapse
    collapse.open = true
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
  })

  // 覆盖：spinner, toast, svg-draw-lines
  it('反馈与动画辅助组件（声明式与命令式）零违规', async () => {
    const theme = await mountTheme()
    theme.innerHTML = `
      <web-ui-spinner description="Loading items"></web-ui-spinner>
      <web-ui-spinner variant="box" description="Loading media"></web-ui-spinner>
      <web-ui-svg-draw-lines no-autoplay>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
          <path d="M2 12 L22 12" stroke="currentColor" fill="none" />
        </svg>
      </web-ui-svg-draw-lines>
    `
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()

    WebUiSpinner.show({ description: 'Saving...' })
    await flushWebComponents(document.body)
    await expect(assertNoA11yViolations(document.body, { profile: 'component' })).resolves.toBeUndefined()
    WebUiSpinner.hide()

    WebUiSpinner.show({ variant: 'box', description: 'Uploading...' })
    await flushWebComponents(document.body)
    await expect(assertNoA11yViolations(document.body, { profile: 'component' })).resolves.toBeUndefined()
    WebUiSpinner.hide()

    toast.info('Saved successfully', { container: theme, duration: 0 })
    toast.error('Operation failed', { container: theme, duration: 0 })
    await flushWebComponents(theme)
    await expect(assertNoA11yViolations(theme, { profile: 'component' })).resolves.toBeUndefined()
    toast._reset()
  })
})
