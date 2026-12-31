import type { ReplaceSourceResultDTO, RestoreSourceInputDTO, RestoreSourceResultDTO } from '@/services/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { SourceType } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

import { isEmptySource } from './presentation'

export interface LibraryRestoreQueueItem {
  id: string
  sourceId: string
  resourceId: string
  resourceTitle: string
  resourceKind: ResourceView['kind']
  kind: ResourceSourceView['type']
  location: string
  source?: ResourceSourceView
  replacementLocation: string
  scanSnapshot?: string
}

export interface LibraryRestoreQueueItemResult {
  item: LibraryRestoreQueueItem
  result: ReplaceSourceResultDTO
}

export interface LibraryRestoreQueueResult {
  completedIds: string[]
  failures: { item: LibraryRestoreQueueItem; cause: unknown }[]
  /** 批量路径下成功项对应的结构化结果，供会话层处理冲突与 upsert。 */
  results: LibraryRestoreQueueItemResult[]
}

export type LibraryRestoreQueueHandlers =
  | {
      /** 批量优先路径：一次提交的待找回项合并为一次 `restoreSources` 调用。 */
      restoreSources: (inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>
    }
  | {
      replaceSource: (sourceId: string, input: string) => Promise<unknown>
      replaceScannedFileSource: (sourceId: string, inputPath: string, snapshot: string) => Promise<unknown>
      onItemStart?: (itemId: string) => void
    }

export function createRestoreSourceInput(item: LibraryRestoreQueueItem): RestoreSourceInputDTO {
  return {
    source_id: item.sourceId,
    target_type: item.kind === 'url' ? SourceType.SourceTypeURL : SourceType.SourceTypeFile,
    location: item.replacementLocation,
    ...(item.kind === 'file' && item.scanSnapshot ? { snapshot: item.scanSnapshot } : {})
  }
}

export function createLibraryRestoreQueueItem(
  resource: ResourceView,
  source: ResourceSourceView
): LibraryRestoreQueueItem {
  return {
    id: source.id,
    sourceId: source.id,
    resourceId: resource.id,
    resourceTitle: resource.title,
    resourceKind: resource.kind,
    kind: source.type,
    location: source.location,
    source,
    replacementLocation: source.type === 'url' ? source.location : ''
  }
}

export function createLibraryRestoreQueue(resources: ResourceView[]): LibraryRestoreQueueItem[] {
  return resources.flatMap(resource => {
    const source = resource.sources.find(item => !item.available && !isEmptySource(item))
    return source ? [createLibraryRestoreQueueItem(resource, source)] : []
  })
}

/**
 * 资源库两类链接入口共用的校验：只收 http/https，其余（file、data、javascript 等）
 * 一律判为无效。返回规范化后的字符串，调用点拿它去落库或入队。
 */
export function normalizeLibraryURL(value: string) {
  const normalized = value.trim()
  if (!normalized) return null
  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

export async function restoreLibraryQueue(
  items: LibraryRestoreQueueItem[],
  handlers: LibraryRestoreQueueHandlers
): Promise<LibraryRestoreQueueResult> {
  if ('restoreSources' in handlers) return restoreLibraryQueueBatch(items, handlers.restoreSources)

  const completedIds: string[] = []
  const failures: LibraryRestoreQueueResult['failures'] = []

  for (const item of items) {
    handlers.onItemStart?.(item.id)
    try {
      if (item.kind === 'file') {
        if (!item.replacementLocation) throw new Error('请选择新文件')
        if (item.scanSnapshot) {
          await handlers.replaceScannedFileSource(item.sourceId, item.replacementLocation, item.scanSnapshot)
        } else {
          await handlers.replaceSource(item.sourceId, item.replacementLocation)
        }
      } else {
        await handlers.replaceSource(item.sourceId, item.replacementLocation)
      }
      completedIds.push(item.id)
    } catch (cause) {
      failures.push({ item, cause })
    }
  }

  return { completedIds, failures, results: [] }
}

async function restoreLibraryQueueBatch(
  items: LibraryRestoreQueueItem[],
  restoreSources: (inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>
): Promise<LibraryRestoreQueueResult> {
  const completedIds: string[] = []
  const failures: LibraryRestoreQueueResult['failures'] = []
  const results: LibraryRestoreQueueItemResult[] = []

  const pendingPositions = new Map<number, number>()
  const inputs: RestoreSourceInputDTO[] = []
  const invalidCauses = new Map<number, Error>()

  items.forEach((item, itemIndex) => {
    if (item.kind === 'file' && !item.replacementLocation) {
      invalidCauses.set(itemIndex, new Error('请选择新文件'))
      return
    }
    pendingPositions.set(itemIndex, inputs.length)
    inputs.push(createRestoreSourceInput(item))
  })

  let batchResults: RestoreSourceResultDTO[] = []
  let batchCause: unknown
  let batchFailed = false
  if (inputs.length > 0) {
    try {
      batchResults = await restoreSources(inputs)
    } catch (cause) {
      batchFailed = true
      batchCause = cause
    }
  }

  const resultByPosition = new Map<number, RestoreSourceResultDTO>()
  batchResults.forEach((result, arrayIndex) => {
    const position = typeof result?.index === 'number' ? result.index : arrayIndex
    resultByPosition.set(position, result)
  })

  items.forEach((item, itemIndex) => {
    const invalidCause = invalidCauses.get(itemIndex)
    if (invalidCause) {
      failures.push({ item, cause: invalidCause })
      return
    }
    if (batchFailed) {
      failures.push({ item, cause: batchCause })
      return
    }
    const position = pendingPositions.get(itemIndex)
    const result = position === undefined ? undefined : resultByPosition.get(position)
    if (!result) {
      failures.push({ item, cause: new Error('批量找回未返回结果') })
      return
    }
    if (result.error || !result.result) {
      failures.push({ item, cause: new Error(result.error || '批量找回未返回结果') })
      return
    }
    const structured = result.result
    completedIds.push(item.id)
    results.push({ item, result: structured })
  })

  return { completedIds, failures, results }
}

export interface RecoveryCandidate {
  sourceID: string
  path: string
  size: number
  modifiedAt: number
  matchReasons: string[]
  snapshot: string
}

export interface RecoveryScanUpdate {
  candidates: RecoveryCandidate[]
  checked: number
  currentDirectory: string
  skipped: number
  done: boolean
  cancelled: boolean
  error: string
}
