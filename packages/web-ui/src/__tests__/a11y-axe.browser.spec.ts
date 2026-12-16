import '@/components/button'
import '@/components/checkbox'
import '@/components/checkbox-group'
import '@/components/dialog'
import '@/components/drawer'
import '@/components/input'
import '@/components/layout'
import '@/components/option'
import '@/components/progress'
import '@/components/progress-circle'
import '@/components/radio'
import '@/components/radio-group'
import '@/components/segmented'
import '@/components/segmented-trigger'
import '@/components/select'
import '@/components/slider'
import '@/components/switch'
import '@/components/theme'

import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiDialog } from '@/components/dialog'
import type { WebUiDrawer } from '@/components/drawer'
import { imagePreview } from '@/components/image-preview'
import type { WebUiTheme } from '@/components/theme'

afterEach(() => {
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

describe('web-ui axe-core 自动化无障碍冒烟（浏览器）', () => {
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
  })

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
          src: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="40" height="40"%3E%3C/svg%3E',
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
})
