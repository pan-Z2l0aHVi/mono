import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/icon'
import '@greypan/web-ui/components/svg-draw-lines'

import { akarIconsCircleCheck } from '@greypan/icons/akar-icons'
import { lucideCopy } from '@greypan/icons/lucide'
import type { WebUiIcon, WebUiSvgDrawLines, WebUiButton } from '@greypan/web-ui'
import { cleanup, render, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { PressDrawIcon } from '..'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('PressDrawIcon', () => {
  it('点击同步切换图标后在下一帧对新图标触发 replay，快速连点也会重播', async () => {
    function Demo() {
      const [copied, setCopied] = useState(false)
      return (
        <web-ui-button onClick={() => setCopied(true)}>
          <PressDrawIcon>
            {copied ? <web-ui-icon icon={akarIconsCircleCheck} /> : <web-ui-icon icon={lucideCopy} />}
          </PressDrawIcon>
        </web-ui-button>
      )
    }

    const view = render(<Demo />)
    const lines = view.container.querySelector<WebUiSvgDrawLines>('web-ui-svg-draw-lines')!
    const replayedIcons: unknown[] = []
    const replaySpy = vi.spyOn(lines, 'replay').mockImplementation(async () => {
      replayedIcons.push(lines.querySelector<WebUiIcon>('web-ui-icon')?.icon)
    })

    const button = view.container.querySelector<WebUiButton>('web-ui-button')!
    button.click()
    await waitFor(() => expect(replaySpy).toHaveBeenCalledTimes(1))
    expect(replayedIcons[0]).toBe(akarIconsCircleCheck)

    // 已处于对勾状态时再次快速点击，仍触发一次 replay
    button.click()
    await waitFor(() => expect(replaySpy).toHaveBeenCalledTimes(2))
    expect(replayedIcons[1]).toBe(akarIconsCircleCheck)

    view.unmount()
  })
})
