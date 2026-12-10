import type { WebUiDrawer } from '@greypan/web-ui'
import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

import type { PreviewState } from './previewSession'

const VIDEO_SEEK_STEP_SECONDS = 5
const VIDEO_SEEK_LARGE_STEP_SECONDS = 10
const INTERACTIVE_SHORTCUT_SELECTOR =
  'button, a[href], input, textarea, select, [contenteditable="true"], web-ui-button'

function isInteractiveEventTarget(event: Event): boolean {
  return event
    .composedPath()
    .some(
      node => node instanceof HTMLElement && (node.isContentEditable || node.matches(INTERACTIVE_SHORTCUT_SELECTOR))
    )
}

function seekVideo(video: HTMLVideoElement, deltaSeconds: number) {
  const nextTime = video.currentTime + deltaSeconds
  const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity
  video.currentTime = Math.min(Math.max(0, nextTime), maxTime)
}

function toggleVideoPlayback(video: HTMLVideoElement) {
  if (video.paused || video.ended) {
    void Promise.resolve(video.play?.()).catch(() => {})
  } else {
    video.pause()
  }
}

export interface UseVideoPreviewShortcutsOptions {
  open: () => boolean
  state: Ref<PreviewState>
  drawerRef: Ref<WebUiDrawer | null>
  videoRef: Ref<HTMLVideoElement | null>
}

export function useVideoPreviewShortcuts(options: UseVideoPreviewShortcutsOptions) {
  function handleVideoShortcutKeydown(event: KeyboardEvent) {
    if (!options.open() || options.state.value.kind !== 'video' || options.state.value.status === 'failed') return
    const video = options.videoRef.value
    if (!video || !video.isConnected) return
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return

    const drawer = options.drawerRef.value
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
      if (!event.repeat) toggleVideoPlayback(video)
      return
    }
    if (key === 'ArrowLeft') {
      event.preventDefault()
      seekVideo(video, -VIDEO_SEEK_STEP_SECONDS)
      return
    }
    if (key === 'ArrowRight') {
      event.preventDefault()
      seekVideo(video, VIDEO_SEEK_STEP_SECONDS)
      return
    }
    if (key === 'j' || key === 'J') {
      event.preventDefault()
      seekVideo(video, -VIDEO_SEEK_LARGE_STEP_SECONDS)
      return
    }
    if (key === 'l' || key === 'L') {
      event.preventDefault()
      seekVideo(video, VIDEO_SEEK_LARGE_STEP_SECONDS)
      return
    }
    if (key === 'Home') {
      event.preventDefault()
      video.currentTime = 0
      return
    }
    if (key === 'End' && Number.isFinite(video.duration) && video.duration > 0) {
      event.preventDefault()
      video.currentTime = video.duration
    }
  }

  watch(
    [
      () => options.open(),
      () => options.state.value.kind,
      () => (options.state.value.kind === 'video' ? options.state.value.status : ''),
      () => (options.state.value.kind === 'video' ? options.state.value.mediaKey : '')
    ] as const,
    ([open, kind, status]) => {
      if (!open || kind !== 'video' || status !== 'ready') return
      void nextTick(() => {
        const video = options.videoRef.value
        if (!video || !video.isConnected || !options.open()) return
        video.focus({ preventScroll: true })
      })
    },
    { immediate: true }
  )

  onMounted(() => {
    window.addEventListener('keydown', handleVideoShortcutKeydown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleVideoShortcutKeydown)
  })
}
