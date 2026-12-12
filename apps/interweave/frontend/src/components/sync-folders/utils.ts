import { toast } from '@greypan/web-ui/components/toast'

import type { SyncFolderDTO } from '@/services/library'

export function joinSyncPath(rootPath: string, relPath: string): string {
  const normalizedRoot = rootPath.replace(/[\\/]+$/, '')
  const sep = normalizedRoot.includes('\\') && !normalizedRoot.includes('/') ? '\\' : '/'
  const rel = sep === '\\' ? relPath.replace(/\//g, '\\') : relPath
  return `${normalizedRoot}${sep}${rel}`
}

export function folderDisplayName(rootPath: string): string {
  const normalized = rootPath.replace(/[\\/]+$/, '')
  const parts = normalized.split(/[\\/]/)
  return parts[parts.length - 1] || rootPath
}

export function isMissingRoot(folder: SyncFolderDTO): boolean {
  return folder.status === 'paused_root_missing'
}

export function formatSyncError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  return '操作失败，请稍后重试'
}

export function notifySyncError(err: unknown): void {
  toast.error(formatSyncError(err), { position: 'top-center' })
}
