import { reactive } from 'vue'

export interface ResourceDownloadProgress {
  bytesWritten: number
  totalBytes: number
  /** 0-100（已知总大小时），未知总大小时为 null */
  percent: number | null
}

const progressByResourceId = reactive<Record<string, ResourceDownloadProgress>>({})

export function getResourceDownloadProgress(resourceId: string): ResourceDownloadProgress | null {
  return progressByResourceId[resourceId] ?? null
}

export function setResourceDownloadProgress(resourceId: string, progress: ResourceDownloadProgress): void {
  if (!resourceId) return
  progressByResourceId[resourceId] = progress
}

export function clearResourceDownloadProgress(resourceId: string): void {
  if (!resourceId) return
  delete progressByResourceId[resourceId]
}

export function resetAllResourceDownloadProgress(): void {
  for (const key of Object.keys(progressByResourceId)) {
    delete progressByResourceId[key]
  }
}
