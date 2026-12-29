import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { z } from 'zod'

import { AppHttpError, isSchemaHttpError } from '../errors'
import {
  clearSchemaMismatchDedupeCache,
  parseResilientArray,
  validateResponse,
  type SchemaMismatchInfo
} from '../schema'

const UserSchema = z.object({
  id: z.string(),
  name: z.string()
})

afterEach(() => {
  clearSchemaMismatchDedupeCache()
})

describe('validateResponse', () => {
  it('returns parsed data on valid payload in strict and resilient modes', () => {
    const data = validateResponse(UserSchema, { id: 'u1', name: 'Ada', extra: true })
    expect(data).toEqual({ id: 'u1', name: 'Ada' })
  })

  it('throws SchemaHttpError in strict mode (default)', () => {
    let caught: unknown
    try {
      validateResponse(UserSchema, { id: 123 }, { endpoint: '/users/1' })
    } catch (error) {
      caught = error
    }

    expect(isSchemaHttpError(caught)).toBe(true)
    if (!isSchemaHttpError(caught)) {
      throw new Error('Expected SchemaHttpError')
    }
    expect(caught.endpoint).toBe('/users/1')
    expect(caught.issues.length).toBeGreaterThan(0)
  })

  it('throws in resilient mode when isDev is true and falls back to rawData when isDev is false', () => {
    const onMismatch = vi.fn<(info: SchemaMismatchInfo) => void>()
    const badPayload = { id: 42 }

    expect(() =>
      validateResponse(UserSchema, badPayload, {
        mode: 'resilient',
        isDev: true,
        endpoint: '/profile',
        onMismatch
      })
    ).toThrow(AppHttpError)
    expect(onMismatch).toHaveBeenCalledTimes(1)

    const fallback = validateResponse(UserSchema, badPayload, {
      mode: 'resilient',
      isDev: false,
      endpoint: '/profile',
      onMismatch
    })
    expect(fallback).toBe(badPayload)
    expect(onMismatch).toHaveBeenCalledTimes(2)
  })

  it('defaults isDev to false (safe in browser/worker without process)', () => {
    const badPayload = { id: 99 }
    const result = validateResponse(UserSchema, badPayload, { mode: 'resilient' })
    expect(result).toBe(badPayload)
  })

  it('deduplicates mismatch reports within dedupeWindowMs per endpoint and issue path', () => {
    const onMismatch = vi.fn<(info: SchemaMismatchInfo) => void>()
    validateResponse(UserSchema, { id: 1 }, { mode: 'resilient', endpoint: '/a', onMismatch, dedupeWindowMs: 5000 })
    validateResponse(UserSchema, { id: 2 }, { mode: 'resilient', endpoint: '/a', onMismatch, dedupeWindowMs: 5000 })
    validateResponse(UserSchema, { id: 3 }, { mode: 'resilient', endpoint: '/b', onMismatch, dedupeWindowMs: 5000 })

    expect(onMismatch).toHaveBeenCalledTimes(2)
  })
})

describe('parseResilientArray', () => {
  it('filters corrupt items in resilient production mode while preserving valid items', () => {
    const onMismatch = vi.fn<(info: SchemaMismatchInfo) => void>()
    const result = parseResilientArray(
      UserSchema,
      [
        { id: '1', name: 'Alice' },
        { id: 2, name: null },
        { id: '3', name: 'Bob' }
      ],
      { isDev: false, endpoint: '/users', onMismatch }
    )

    expect(result).toEqual([
      { id: '1', name: 'Alice' },
      { id: '3', name: 'Bob' }
    ])
    expect(onMismatch).toHaveBeenCalledTimes(1)
    expect(onMismatch.mock.calls[0]?.[0]?.index).toBe(1)
  })

  it('supports onInvalidItem fallback transformer', () => {
    const result = parseResilientArray(UserSchema, [{ id: '1', name: 'Alice' }, { id: 2 }], {
      isDev: false,
      onInvalidItem: (_raw, index) => ({ id: `fallback-${index}`, name: 'Unknown' })
    })

    expect(result).toEqual([
      { id: '1', name: 'Alice' },
      { id: 'fallback-1', name: 'Unknown' }
    ])
  })

  it('returns empty array on non-array payload in resilient prod mode and throws in dev or strict mode', () => {
    const onMismatch = vi.fn<(info: SchemaMismatchInfo) => void>()
    expect(parseResilientArray(UserSchema, { not: 'array' }, { isDev: false, onMismatch })).toEqual([])
    expect(onMismatch).toHaveBeenCalledTimes(1)

    expect(() => parseResilientArray(UserSchema, { not: 'array' }, { isDev: true })).toThrow(AppHttpError)
    expect(() => parseResilientArray(UserSchema, [{ id: 1 }], { mode: 'strict' })).toThrow(AppHttpError)
  })
})
