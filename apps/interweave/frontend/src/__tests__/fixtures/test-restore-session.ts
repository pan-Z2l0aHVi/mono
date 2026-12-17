import type { LibraryRuntime } from '@/services/library'
import { createPreviewLease } from '@/utils/library/preview-lease'
import type { LibraryRestoreQueueItem, RecoveryScanUpdate } from '@/utils/library/restore'
import { createRestoreSession, type RestorePorts, type RestoreSession } from '@/utils/library/restore-session'

import { ResourceKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

export function createTestRestoreLease(
  overrides: {
    prepareFilePreview?: LibraryRuntime['resources']['prepareFilePreview']
    releaseFilePreview?: LibraryRuntime['resources']['releaseFilePreview']
  } = {}
) {
  const runtime = {
    isAvailable: true,
    resources: {
      prepareFilePreview: overrides.prepareFilePreview ?? (async () => ({ kind: ResourceKind.ResourceKindImage })),
      releaseFilePreview: overrides.releaseFilePreview ?? (async () => undefined)
    },
    events: { onPreviewRevoked: () => () => {} }
  } as unknown as LibraryRuntime
  return createPreviewLease(runtime)
}

export function createTestRestoreSession(
  options: {
    queue?: LibraryRestoreQueueItem[]
    open?: boolean
    allUnavailableFiles?: LibraryRestoreQueueItem[] | (() => LibraryRestoreQueueItem[])
    ports?: Partial<RestorePorts>
  } = {}
): { session: RestoreSession; dispose: () => void } {
  const ownedLease = options.ports?.lease ? null : createTestRestoreLease()
  const lease = options.ports?.lease ?? ownedLease!
  const unavailableSource = options.allUnavailableFiles
  const allUnavailableFiles: () => LibraryRestoreQueueItem[] =
    typeof unavailableSource === 'function' ? unavailableSource : () => unavailableSource ?? []

  const defaultPollScan = async (): Promise<RecoveryScanUpdate> => ({
    candidates: [],
    checked: 0,
    currentDirectory: '',
    skipped: 0,
    done: true,
    cancelled: false,
    error: ''
  })

  const session = createRestoreSession(
    { allUnavailableFiles },
    {
      chooseFilePath: async () => null,
      chooseDirectory: async () => null,
      startScan: async () => 'scan',
      pollScan: defaultPollScan,
      cancelScan: async () => undefined,
      discardScan: async () => undefined,
      replaceSource: async () => undefined,
      replaceScannedFileSource: async () => undefined,
      lease,
      ...options.ports
    }
  )

  if (options.open !== false && options.queue?.length) {
    session.openWith(options.queue)
  } else if (options.open) {
    session.setOpen(true)
  }

  return {
    session,
    dispose: () => {
      session.dispose()
      ownedLease?.dispose()
    }
  }
}
