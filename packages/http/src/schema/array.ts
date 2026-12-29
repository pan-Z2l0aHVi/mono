import { z } from 'zod'

import { AppHttpError } from '../errors'

import { reportSchemaMismatch, type SchemaValidationConfig } from './parse'

export interface ResilientArrayConfig<TOutput> extends SchemaValidationConfig {
  /** Optional fallback transformer for an invalid array item; omit to filter the bad item out. */
  onInvalidItem?: (rawItem: unknown, index: number, error: z.ZodError) => TOutput | undefined
}

const topLevelArraySchema = z.array(z.unknown())

export function parseResilientArray<TItem extends z.ZodType>(
  itemSchema: TItem,
  rawData: unknown,
  config?: ResilientArrayConfig<z.output<TItem>>
): Array<z.output<TItem>> {
  const mode = config?.mode ?? 'resilient'
  const isDev = config?.isDev ?? false

  const topLevel = topLevelArraySchema.safeParse(rawData)
  if (!topLevel.success) {
    if (mode === 'resilient') {
      reportSchemaMismatch(
        {
          endpoint: config?.endpoint,
          error: topLevel.error,
          rawData
        },
        config?.onMismatch,
        config?.dedupeWindowMs
      )
      if (!isDev) return []
    }

    throw new AppHttpError({
      kind: 'schema',
      message: topLevel.error.message || 'Expected array response payload',
      code: 'schema_validation_error',
      issues: topLevel.error.issues,
      endpoint: config?.endpoint,
      rawData,
      cause: topLevel.error
    })
  }

  const validItems: Array<z.output<TItem>> = []
  for (let index = 0; index < topLevel.data.length; index++) {
    const item = topLevel.data[index]
    const parsed = itemSchema.safeParse(item)
    if (parsed.success) {
      validItems.push(parsed.data)
      continue
    }

    if (mode === 'strict') {
      throw new AppHttpError({
        kind: 'schema',
        message: parsed.error.message || `Invalid item at index ${index}`,
        code: 'schema_validation_error',
        issues: parsed.error.issues,
        endpoint: config?.endpoint,
        rawData: item,
        cause: parsed.error
      })
    }

    reportSchemaMismatch(
      {
        endpoint: config?.endpoint,
        error: parsed.error,
        rawData: item,
        index
      },
      config?.onMismatch,
      config?.dedupeWindowMs
    )

    if (isDev) {
      throw new AppHttpError({
        kind: 'schema',
        message: parsed.error.message || `Invalid item at index ${index}`,
        code: 'schema_validation_error',
        issues: parsed.error.issues,
        endpoint: config?.endpoint,
        rawData: item,
        cause: parsed.error
      })
    }

    const fallback = config?.onInvalidItem?.(item, index, parsed.error)
    if (fallback !== undefined) {
      validItems.push(fallback)
    }
  }

  return validItems
}
