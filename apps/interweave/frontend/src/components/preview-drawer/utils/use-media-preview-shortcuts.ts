import type { WebUiDrawer } from '@greypan/web-ui'
import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

import type { PreviewState } from '@/utils/library/preview-session'

const MEDIA_SEEK_STEP_SECONDS = 5
const MEDIA_SEEK_LARGE_STEP_SECONDS = 10
const MEDIA_VOLUME_STEP = 0.05
const INTERACTIVE_SHORTCUT_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  'web-ui-button',
  'web-ui-dropdown',
  'web-ui-dropdown-item',
  'web-ui-select',
  'web-ui-switch',
  'web-ui-slider',
  '[role="menuitem"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="option"]',
  '[role="slider"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="tab"]'
].join(', ')

export const MEDIA_KEY_SHORTCUTS = 'Space k ArrowLeft ArrowRight j l Home End ArrowUp ArrowDown m'

type MediaPreviewState = Extract<PreviewState, { kind: 'video' | 'audio' }>

function isMediaPreviewState(state: PreviewState): state is MediaPreviewState {
  return state.kind === 'video' || state.kind === 'audio'
}

function isInteractiveEventTarget(event: Event): boolean {
  return event
    .composedPath()
    .some(
      node => node instanceof HTMLElement && (node.isContentEditable || node.matches(INTERACTIVE_SHORTCUT_SELECTOR))
    )
}

function hasExternalOpenDialog(drawer: HTMLElement | null): boolean {
  const dialogs = document.querySelectorAll('dialog[open], web-ui-dialog[open]')
  for (const dialog of dialogs) {
    if (!drawer || !drawer.contains(dialog)) {
      return true
    }
  }
  return false
}

function seekMedia(media: HTMLMediaElement, deltaSeconds: number) {
  const nextTime = media.currentTime + deltaSeconds
  const maxTime = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : Infinity
  media.currentTime = Math.min(Math.max(0, nextTime), maxTime)
}

function toggleMediaPlayback(media: HTMLMediaElement) {
  if (media.paused || media.ended) {
    void Promise.resolve(media.play?.()).catch(() => {})
  } else {
    media.pause()
  }
}

function adjustMediaVolume(media: HTMLMediaElement, delta: number) {
  const next = Math.min(1, Math.max(0, Math.round((media.volume + delta) * 100) / 100))
  media.volume = next
  if (delta > 0 && media.muted && next > 0) {
    media.muted = false
  }
}

export interface UseMediaPreviewShortcutsOptions {
  open: () => boolean
  state: Ref<PreviewState>
  drawerRef: Ref<WebUiDrawer | null>
  videoRef: Ref<HTMLVideoElement | null>
  videoFocusRef: Ref<HTMLElement | null>
  audioRef: Ref<HTMLAudioElement | null>
  audioFocusRef: Ref<HTMLElement | null>
}

export function useMediaPreviewShortcuts(options: UseMediaPreviewShortcutsOptions) {
  function resolveActiveMedia(): HTMLMediaElement | null {
    const current = options.state.value
    if (!isMediaPreviewState(current) || current.status === 'failed') return null
    return current.kind === 'video' ? options.videoRef.value : options.audioRef.value
  }

  function handleMediaShortcutKeydown(event: KeyboardEvent) {
    if (!options.open()) return
    const media = resolveActiveMedia()
    if (!media || !media.isConnected) return
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return

    const drawer = options.drawerRef.value
    if (hasExternalOpenDialog(drawer)) return
    const active = document.activeElement
    if (
      drawer &&
      active &&
      active !== document.body &&
      active !== document.documentElement &&
      !drawer.contains(active)
    ) {
      return
    }
    if (isInteractiveEventTarget(event)) return

    const key = event.key
    if (key === ' ' || event.code === 'Space' || key === 'k' || key === 'K') {
      event.preventDefault()
      if (!event.repeat) toggleMediaPlayback(media)
      return
    }
    if (key === 'ArrowLeft') {
      event.preventDefault()
      seekMedia(media, -MEDIA_SEEK_STEP_SECONDS)
      return
    }
    if (key === 'ArrowRight') {
      event.preventDefault()
      seekMedia(media, MEDIA_SEEK_STEP_SECONDS)
      return
    }
    if (key === 'j' || key === 'J') {
      event.preventDefault()
      seekMedia(media, -MEDIA_SEEK_LARGE_STEP_SECONDS)
      return
    }
    if (key === 'l' || key === 'L') {
      event.preventDefault()
      seekMedia(media, MEDIA_SEEK_LARGE_STEP_SECONDS)
      return
    }
    if (key === 'Home') {
      event.preventDefault()
      media.currentTime = 0
      return
    }
    if (key === 'End' && Number.isFinite(media.duration) && media.duration > 0) {
      event.preventDefault()
      media.currentTime = media.duration
      return
    }
    if (key === 'm' || key === 'M') {
      event.preventDefault()
      if (!event.repeat) media.muted = !media.muted
      return
    }
    if (key === 'ArrowUp') {
      event.preventDefault()
      adjustMediaVolume(media, MEDIA_VOLUME_STEP)
      return
    }
    if (key === 'ArrowDown') {
      event.preventDefault()
      adjustMediaVolume(media, -MEDIA_VOLUME_STEP)
    }
  }

  watch(
    () => {
      const current = options.state.value
      if (!options.open() || !isMediaPreviewState(current) || current.status !== 'ready') return null
      return `${current.kind}:${current.mediaKey}`
    },
    focusKey => {
      if (!focusKey) return
      void nextTick(() => {
        const current = options.state.value
        if (!options.open() || !isMediaPreviewState(current) || current.status !== 'ready') return
        const target = current.kind === 'video' ? options.videoFocusRef.value : options.audioFocusRef.value
        if (!target || !target.isConnected) return
        target.focus({ preventScroll: true })
      })
    },
    { immediate: true }
  )

  onMounted(() => {
    window.addEventListener('keydown', handleMediaShortcutKeydown, { capture: true })
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleMediaShortcutKeydown, { capture: true })
  })
}
