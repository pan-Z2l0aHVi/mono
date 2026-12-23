// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { navigatePopoverLinks } from '../search/link-navigation'

describe('navigatePopoverLinks', () => {
  afterEach(() => document.body.replaceChildren())

  it('moves between the input and links without cycling and reports handled state', () => {
    const input = document.createElement('input')
    const links = [document.createElement('a'), document.createElement('a')]
    const outside = document.createElement('button')
    for (const link of links) link.href = '/example'
    document.body.append(input, ...links, outside)

    const results: boolean[] = []
    for (const element of [input, ...links, outside]) {
      element.addEventListener('keydown', event => {
        if (event instanceof KeyboardEvent) {
          results.push(navigatePopoverLinks(event, input, links))
        }
      })
    }

    const press = (element: HTMLElement, key: string) => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true })
      element.dispatchEvent(event)
      return { prevented: event.defaultPrevented, handled: results.pop() }
    }

    input.focus()
    expect(press(input, 'Enter')).toEqual({ prevented: false, handled: false })
    expect(press(input, 'ArrowUp')).toEqual({ prevented: false, handled: false })
    expect(document.activeElement).toBe(input)

    expect(press(input, 'ArrowDown')).toEqual({ prevented: true, handled: true })
    expect(document.activeElement).toBe(links[0])
    expect(press(links[0]!, 'ArrowDown')).toEqual({ prevented: true, handled: true })
    expect(document.activeElement).toBe(links[1])
    expect(press(links[1]!, 'ArrowDown')).toEqual({ prevented: false, handled: false })
    expect(document.activeElement).toBe(links[1])

    expect(press(links[1]!, 'ArrowUp')).toEqual({ prevented: true, handled: true })
    expect(document.activeElement).toBe(links[0])
    expect(press(links[0]!, 'ArrowUp')).toEqual({ prevented: true, handled: true })
    expect(document.activeElement).toBe(input)

    outside.focus()
    expect(press(outside, 'ArrowDown')).toEqual({ prevented: false, handled: false })
    expect(document.activeElement).toBe(outside)
  })
})
