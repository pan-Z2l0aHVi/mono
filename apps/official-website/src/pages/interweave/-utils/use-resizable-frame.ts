import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'

// Match Interweave desktop app's native window minimum constraints (apps/interweave/main.go).
export const MIN_WIDTH = 400
export const MIN_HEIGHT = 600
export const DEFAULT_HEIGHT = 720
export const MAX_HEIGHT = 900
export const KEYBOARD_RESIZE_STEP = 32
export const FULL_WIDTH_SNAP_PX = 4
const CENTER_ANCHORED_WIDTH_MULTIPLIER = 2

export type ResizeEdge = 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right'

interface DragState {
  edge: ResizeEdge
  startX: number
  startY: number
  startWidth: number
  startHeight: number
  maxWidth: number
  pointerId: number
  handleEl: HTMLDivElement
}

interface FrameDimensions {
  width: number
  height: number
}

interface ResizeBounds {
  maxWidth: number
}

interface ResizedResult {
  updatesWidth: boolean
  nextWidth: number
  customWidth: number | null
  updatesHeight: boolean
  nextHeight: number
}

function getHorizontalSign(edge: ResizeEdge): -1 | 0 | 1 {
  if (edge === 'right' || edge === 'bottom-right') return 1
  if (edge === 'left' || edge === 'bottom-left') return -1
  return 0
}

function supportsHeightResize(edge: ResizeEdge): boolean {
  return edge === 'bottom' || edge === 'bottom-left' || edge === 'bottom-right'
}

function computeResizedDimensions(
  edge: ResizeEdge,
  current: FrameDimensions,
  deltaWidth: number,
  deltaHeight: number,
  bounds: ResizeBounds
): ResizedResult {
  const updatesWidth = getHorizontalSign(edge) !== 0
  const updatesHeight = supportsHeightResize(edge)

  const nextWidth = updatesWidth
    ? Math.round(Math.min(bounds.maxWidth, Math.max(MIN_WIDTH, current.width + deltaWidth)))
    : Math.round(current.width)
  const customWidth = nextWidth >= bounds.maxWidth - FULL_WIDTH_SNAP_PX ? null : nextWidth

  const nextHeight = updatesHeight
    ? Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, current.height + deltaHeight)))
    : Math.round(current.height)

  return {
    updatesWidth,
    nextWidth,
    customWidth,
    updatesHeight,
    nextHeight
  }
}

export function useResizableFrame() {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragState | null>(null)

  const [customWidth, setCustomWidth] = useState<number | null>(null)
  const [customHeight, setCustomHeight] = useState<number>(DEFAULT_HEIGHT)
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null)
  const [maxWidth, setMaxWidth] = useState<number>(1280)
  const [activeEdge, setActiveEdge] = useState<ResizeEdge | null>(null)

  const isDragging = activeEdge !== null

  const endResize = useCallback(() => {
    const drag = dragRef.current
    if (drag) {
      try {
        if (drag.handleEl.hasPointerCapture(drag.pointerId)) {
          drag.handleEl.releasePointerCapture(drag.pointerId)
        }
      } catch {
        // Ignore synthetic/detached pointer capture release errors.
      }
      dragRef.current = null
    }
    setActiveEdge(null)
  }, [])

  const endResizeForPointer = useCallback(
    (pointerId: number) => {
      const drag = dragRef.current
      if (!drag || pointerId !== drag.pointerId) return
      endResize()
    },
    [endResize]
  )

  const handleLostPointerCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      endResizeForPointer(event.pointerId)
    },
    [endResizeForPointer]
  )

  const startResize = useCallback((edge: ResizeEdge, event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (dragRef.current) return
    const frameEl = frameRef.current
    const stageEl = stageRef.current
    if (!frameEl || !stageEl) return

    const frameRect = frameEl.getBoundingClientRect()
    const stageWidth = stageEl.getBoundingClientRect().width
    const handleEl = event.currentTarget

    try {
      handleEl.setPointerCapture(event.pointerId)
    } catch {
      // Fall back to window listeners if pointer capture is unavailable (e.g. synthetic events).
    }

    dragRef.current = {
      edge,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: frameRect.width,
      startHeight: frameRect.height,
      maxWidth: stageWidth,
      pointerId: event.pointerId,
      handleEl
    }
    setMeasuredWidth(Math.round(frameRect.width))
    setMaxWidth(Math.round(stageWidth))
    setActiveEdge(edge)
  }, [])

  useEffect(() => {
    if (!isDragging) return

    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return

      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      const horizontalSign = getHorizontalSign(drag.edge)

      const result = computeResizedDimensions(
        drag.edge,
        { width: drag.startWidth, height: drag.startHeight },
        horizontalSign * dx * CENTER_ANCHORED_WIDTH_MULTIPLIER,
        dy,
        { maxWidth: drag.maxWidth }
      )

      if (result.updatesWidth) {
        setMeasuredWidth(result.nextWidth)
        setCustomWidth(result.customWidth)
      }

      if (result.updatesHeight) {
        setCustomHeight(result.nextHeight)
      }
    }

    const onPointerEnd = (event: PointerEvent) => {
      endResizeForPointer(event.pointerId)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    window.addEventListener('blur', endResize)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      window.removeEventListener('blur', endResize)
    }
  }, [endResize, endResizeForPointer, isDragging])

  const isResized = customWidth !== null || customHeight !== DEFAULT_HEIGHT

  const resetSize = useCallback(() => {
    setCustomWidth(null)
    setCustomHeight(DEFAULT_HEIGHT)
    setMeasuredWidth(null)
  }, [])

  const handleResizeKeyDown = useCallback(
    (edge: ResizeEdge, event: ReactKeyboardEvent<HTMLDivElement>) => {
      const frameEl = frameRef.current
      const stageEl = stageRef.current
      if (!frameEl || !stageEl) return

      if (event.key === 'Home') {
        event.preventDefault()
        resetSize()
        return
      }

      const stageWidth = Math.round(stageEl.getBoundingClientRect().width)
      const currentWidth = Math.round(frameEl.getBoundingClientRect().width)
      const currentHeight = customHeight

      const horizontalSign = getHorizontalSign(edge)
      if (horizontalSign !== 0 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault()
        const keyDir = event.key === 'ArrowRight' ? 1 : -1
        const result = computeResizedDimensions(
          edge,
          { width: currentWidth, height: currentHeight },
          horizontalSign * keyDir * KEYBOARD_RESIZE_STEP,
          0,
          { maxWidth: stageWidth }
        )
        setMaxWidth(stageWidth)
        setMeasuredWidth(result.nextWidth)
        setCustomWidth(result.customWidth)
        return
      }

      if (supportsHeightResize(edge) && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault()
        const deltaHeight = event.key === 'ArrowDown' ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP
        const result = computeResizedDimensions(edge, { width: currentWidth, height: currentHeight }, 0, deltaHeight, {
          maxWidth: stageWidth
        })
        setCustomHeight(result.nextHeight)
      }
    },
    [customHeight, resetSize]
  )

  const displayedWidth = customWidth ?? measuredWidth
  const ariaWidthValue = displayedWidth ?? maxWidth
  const ariaWidthMax = maxWidth

  return {
    stageRef,
    frameRef,
    customWidth,
    customHeight,
    displayedWidth,
    ariaWidthValue,
    ariaWidthMax,
    activeEdge,
    isDragging,
    isResized,
    startResize,
    handleLostPointerCapture,
    handleResizeKeyDown,
    resetSize
  }
}
