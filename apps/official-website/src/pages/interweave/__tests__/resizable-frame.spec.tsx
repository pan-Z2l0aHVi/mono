import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { LocaleProvider, loadSiteLocale, useSiteLocale } from '@/i18n/locale'
import { siteStorage } from '@/utils/storage'
import { ThemeProvider, useSiteTheme } from '@/utils/theme'

import { LiveDemoSection } from '../-components/LiveDemoSection'
import { DEMO_SETTINGS_MESSAGE_TYPE } from '../-utils/demo-url'
import { DEFAULT_HEIGHT, KEYBOARD_RESIZE_STEP, MAX_HEIGHT, MIN_HEIGHT, MIN_WIDTH } from '../-utils/use-resizable-frame'

const STAGE_WIDTH = 1000
const INITIAL_WIDTH = STAGE_WIDTH

function renderWithProviders(ui: ReactElement) {
  return render(
    <LocaleProvider initialLocale="zh-CN">
      <ThemeProvider>{ui}</ThemeProvider>
    </LocaleProvider>
  )
}

function getDemoHandles() {
  const widthHandles = screen.getAllByRole('separator', { name: '拖曳调整窗口宽度' })
  const heightHandle = screen.getByRole('separator', { name: '拖曳调整窗口高度' })
  const cornerHandles = screen.getAllByRole('button', { name: '拖曳同时调整窗口宽高' })
  expect(widthHandles).toHaveLength(2)
  expect(cornerHandles).toHaveLength(2)
  return {
    left: widthHandles[0],
    right: widthHandles[1],
    bottom: heightHandle,
    bottomLeft: cornerHandles[0],
    bottomRight: cornerHandles[1]
  }
}

function getFrameAndStage(container: HTMLElement) {
  const frame = container.querySelector<HTMLDivElement>('[data-demo-frame]')
  if (!frame) throw new Error('Expected [data-demo-frame] element')
  const stage = frame.parentElement
  if (!(stage instanceof HTMLDivElement)) throw new Error('Expected stage HTMLDivElement')
  return { frame, stage }
}

function mockLayoutRects(
  stage: HTMLDivElement,
  frame: HTMLDivElement,
  dimensions: { stageWidth?: number; frameWidth?: number; frameHeight?: number } = {}
) {
  const stageWidth = dimensions.stageWidth ?? STAGE_WIDTH
  const frameWidth = dimensions.frameWidth ?? INITIAL_WIDTH
  const frameHeight = dimensions.frameHeight ?? DEFAULT_HEIGHT

  vi.spyOn(stage, 'getBoundingClientRect').mockImplementation(
    () =>
      ({
        width: stageWidth,
        height: frameHeight,
        top: 0,
        left: 0,
        right: stageWidth,
        bottom: frameHeight,
        x: 0,
        y: 0,
        toJSON: () => ({})
      }) as DOMRect
  )

  vi.spyOn(frame, 'getBoundingClientRect').mockImplementation(
    () =>
      ({
        width: frameWidth,
        height: frameHeight,
        top: 0,
        left: 0,
        right: frameWidth,
        bottom: frameHeight,
        x: 0,
        y: 0,
        toJSON: () => ({})
      }) as DOMRect
  )
}

function createPointerEvent(
  type: 'pointermove' | 'pointerup' | 'pointercancel' | 'lostpointercapture',
  options: { clientX?: number; clientY?: number; pointerId: number }
): Event {
  const EventCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent
  const event = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.clientX ?? 0,
    clientY: options.clientY ?? 0
  })
  Object.defineProperty(event, 'pointerId', { value: options.pointerId, configurable: true })
  return event
}

function SettingsToggleControls() {
  const { setTheme } = useSiteTheme()
  const { setLocale } = useSiteLocale()
  return (
    <div>
      <button type="button" onClick={() => setTheme('light')}>
        switch-theme-light
      </button>
      <button type="button" onClick={() => setLocale('en')}>
        switch-locale-en
      </button>
    </div>
  )
}

describe('LiveDemoSection resizable frame', () => {
  beforeEach(async () => {
    localStorage.clear()
    await loadSiteLocale('zh-CN')
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('supports pointer drag on left, right, and bottom edges with min/max clamping and full-width snap', () => {
    const { container } = renderWithProviders(<LiveDemoSection />)
    const { frame, stage } = getFrameAndStage(container)
    const handles = getDemoHandles()
    mockLayoutRects(stage, frame)

    // Right handle: drag inward by 100px -> width shrinks by 200px (symmetric resize)
    fireEvent.pointerDown(handles.right, { clientX: 500, clientY: 300, pointerId: 1 })
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 400, clientY: 300, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 200}px`)

    // Drag within FULL_WIDTH_SNAP_PX of maxWidth -> snaps back to 100%
    const snapDx = -1 // startWidth + (-1) * 2 = INITIAL_WIDTH - 2 (within threshold)
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 500 + snapDx, clientY: 300, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe('100%')

    // Drag far inward -> clamps to MIN_WIDTH
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: -1000, clientY: 300, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${MIN_WIDTH}px`)
    act(() => {
      window.dispatchEvent(createPointerEvent('pointerup', { clientX: -1000, clientY: 300, pointerId: 1 }))
    })

    // Left handle: drag inward (positive dx) -> narrows symmetrically
    fireEvent.pointerDown(handles.left, { clientX: 100, clientY: 300, pointerId: 2 })
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 250, clientY: 300, pointerId: 2 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 300}px`)
    act(() => {
      window.dispatchEvent(createPointerEvent('pointerup', { clientX: 250, clientY: 300, pointerId: 2 }))
    })

    // Bottom handle: drag down/up and verify MIN_HEIGHT and MAX_HEIGHT clamping
    fireEvent.pointerDown(handles.bottom, { clientX: 500, clientY: 600, pointerId: 3 })
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 500, clientY: 680, pointerId: 3 }))
    })
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT + 80}px`)

    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 500, clientY: 2000, pointerId: 3 }))
    })
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${MAX_HEIGHT}px`)

    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 500, clientY: -2000, pointerId: 3 }))
    })
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${MIN_HEIGHT}px`)
    act(() => {
      window.dispatchEvent(createPointerEvent('pointerup', { clientX: 500, clientY: -2000, pointerId: 3 }))
    })
  })

  it('supports pointer drag on bottom-left and bottom-right corner handles for simultaneous width and height resize', () => {
    const { container } = renderWithProviders(<LiveDemoSection />)
    const { frame, stage } = getFrameAndStage(container)
    const handles = getDemoHandles()
    mockLayoutRects(stage, frame)

    // Bottom-left: moving right (+80) narrows width by 160, moving down (+60) increases height by 60
    fireEvent.pointerDown(handles.bottomLeft, { clientX: 100, clientY: 600, pointerId: 1 })
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 180, clientY: 660, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 160}px`)
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT + 60}px`)
    act(() => {
      window.dispatchEvent(createPointerEvent('pointerup', { clientX: 180, clientY: 660, pointerId: 1 }))
    })

    // Bottom-right: moving left (-120) narrows width by 240, moving up (-50) decreases height by 50
    fireEvent.pointerDown(handles.bottomRight, { clientX: 900, clientY: 600, pointerId: 2 })
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 780, clientY: 550, pointerId: 2 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 240}px`)
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT - 50}px`)
    act(() => {
      window.dispatchEvent(createPointerEvent('pointerup', { clientX: 780, clientY: 550, pointerId: 2 }))
    })
  })

  it('isolates active drag from secondary pointers across move, up, cancel, and lostpointercapture while blur cleans up', () => {
    const { container } = renderWithProviders(<LiveDemoSection />)
    const { frame, stage } = getFrameAndStage(container)
    const handles = getDemoHandles()
    mockLayoutRects(stage, frame)

    fireEvent.pointerDown(handles.right, { clientX: 500, clientY: 300, pointerId: 1 })
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 450, clientY: 300, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 100}px`)

    // Secondary pointer events must not hijack or cancel pointer 1
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 100, clientY: 300, pointerId: 2 }))
      window.dispatchEvent(createPointerEvent('pointerup', { clientX: 100, clientY: 300, pointerId: 2 }))
      window.dispatchEvent(createPointerEvent('pointercancel', { clientX: 100, clientY: 300, pointerId: 2 }))
      handles.right.dispatchEvent(createPointerEvent('lostpointercapture', { pointerId: 2 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 100}px`)
    expect(frame.className).toContain('select-none')

    // Primary pointer still drives resize after secondary pointer interference
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 400, clientY: 300, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 200}px`)

    // Window blur unconditionally ends the active drag
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(frame.className).not.toContain('select-none')

    // Further pointer 1 moves after blur are ignored
    act(() => {
      window.dispatchEvent(createPointerEvent('pointermove', { clientX: 250, clientY: 300, pointerId: 1 }))
    })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - 200}px`)
  })

  it('resizes via keyboard arrows on edge and corner handles and resets on Home', () => {
    const { container } = renderWithProviders(<LiveDemoSection />)
    const { frame, stage } = getFrameAndStage(container)
    const handles = getDemoHandles()
    mockLayoutRects(stage, frame)

    // Right handle ArrowLeft shrinks width by KEYBOARD_RESIZE_STEP
    fireEvent.keyDown(handles.right, { key: 'ArrowLeft' })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - KEYBOARD_RESIZE_STEP}px`)

    // Left handle ArrowRight shrinks width by KEYBOARD_RESIZE_STEP (from current mocked frame rect)
    fireEvent.keyDown(handles.left, { key: 'ArrowRight' })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - KEYBOARD_RESIZE_STEP}px`)

    // Bottom handle ArrowDown increases height by KEYBOARD_RESIZE_STEP
    fireEvent.keyDown(handles.bottom, { key: 'ArrowDown' })
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT + KEYBOARD_RESIZE_STEP}px`)

    // Corner handle supports both axes
    fireEvent.keyDown(handles.bottomLeft, { key: 'ArrowRight' })
    expect(frame.style.getPropertyValue('--demo-w')).toBe(`${INITIAL_WIDTH - KEYBOARD_RESIZE_STEP}px`)
    fireEvent.keyDown(handles.bottomRight, { key: 'ArrowUp' })
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT}px`)

    // Change height again then verify Home resets both width and height
    fireEvent.keyDown(handles.bottom, { key: 'ArrowDown' })
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT + KEYBOARD_RESIZE_STEP}px`)
    fireEvent.keyDown(handles.bottom, { key: 'Home' })
    expect(frame.style.getPropertyValue('--demo-w')).toBe('100%')
    expect(frame.style.getPropertyValue('--demo-h')).toBe(`${DEFAULT_HEIGHT}px`)
  })

  it('syncs theme and locale changes live via postMessage after iframe load without changing iframe src', async () => {
    siteStorage.set('theme', 'dark')
    renderWithProviders(
      <>
        <SettingsToggleControls />
        <LiveDemoSection />
      </>
    )

    const iframe = screen.getByTitle('Interweave 在线交互演示') as HTMLIFrameElement
    const initialSrc = iframe.src
    const postMessage = vi.fn<(message: unknown, targetOrigin: string) => void>()
    Object.defineProperty(iframe, 'contentWindow', {
      value: { postMessage },
      configurable: true
    })

    fireEvent.load(iframe)
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: DEMO_SETTINGS_MESSAGE_TYPE,
        theme: 'dark',
        lang: 'zh-CN'
      },
      expect.any(String)
    )

    postMessage.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'switch-theme-light' }))
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: DEMO_SETTINGS_MESSAGE_TYPE,
        theme: 'light',
        lang: 'zh-CN'
      },
      expect.any(String)
    )

    postMessage.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'switch-locale-en' }))
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith(
        {
          type: DEMO_SETTINGS_MESSAGE_TYPE,
          theme: 'light',
          lang: 'en'
        },
        expect.any(String)
      )
    })
    expect(iframe.src).toBe(initialSrc)
  })
})
