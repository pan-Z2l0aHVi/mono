// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import FileExtensionDemo from '../demos/js-kit/string/FileExtensionDemo.vue'

enableAutoUnmount(afterEach)

describe('FileExtensionDemo', () => {
  it('输入空串或无扩展名文件名时渲染可恢复错误态而不崩溃', async () => {
    const wrapper = mount(FileExtensionDemo)
    const input = wrapper.get('input')

    expect(wrapper.text()).toContain('"gz"')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    await input.setValue('')
    expect(wrapper.get('[role="alert"]').text()).toContain('Filename is invalid.')

    await input.setValue('README')
    expect(wrapper.get('[role="alert"]').text()).toContain('Filename has no extension.')

    await input.setValue('logo.svg')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('"svg"')

    wrapper.unmount()
  })
})
