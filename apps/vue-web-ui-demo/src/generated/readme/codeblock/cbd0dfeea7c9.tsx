import '@greypan/web-ui/components/dialog'

import type { WebUiDialog } from '@greypan/web-ui'
import { type DetailedHTMLProps, type HTMLAttributes, type ReactNode, useEffect, useRef } from 'react'

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'web-ui-dialog': DetailedHTMLProps<HTMLAttributes<WebUiDialog>, WebUiDialog>
    }
  }
}

interface DialogProps {
  open: boolean
  noScrollLock?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
}

export function Dialog({ open, noScrollLock = false, onOpenChange, children }: DialogProps) {
  const ref = useRef<WebUiDialog | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.open = open
    el.noScrollLock = noScrollLock
  }, [open, noScrollLock])

  useEffect(() => {
    const el = ref.current
    if (!el || !onOpenChange) return
    const handler = (event: Event) => onOpenChange((event as CustomEvent<{ open: boolean }>).detail.open)
    el.addEventListener('open-change', handler)
    return () => el.removeEventListener('open-change', handler)
  }, [onOpenChange])

  return <web-ui-dialog ref={ref}>{children}</web-ui-dialog>
}
