import { definePlugin } from '@greypan/js-kit'
import type { LitElement } from 'lit'

import { resolveBuiltinLabel } from '@/shared/locale/builtin-labels'
import { normalizeNumber } from '@/shared/normalize'

export const PROGRESS_DEFAULT_MAX = 100
export const PROGRESS_MAX_SAFE = Number.MAX_SAFE_INTEGER

/** 将原始进度值规范化到 `0..MAX_SAFE_INTEGER`；非法输入回退为 `0`。 */
export function normalizeProgressValue(raw: unknown): number {
  return normalizeNumber(raw, 0, PROGRESS_MAX_SAFE, 0)
}

/** 将原始上限规范化为有限正数（上限 `MAX_SAFE_INTEGER`）；非法或非正输入回退为 `100`。 */
export function normalizeProgressMax(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.min(PROGRESS_MAX_SAFE, raw)
    : PROGRESS_DEFAULT_MAX
}

/** 计算 `value / max` 对应的百分比（`0..100` 有限数值）。 */
export function computeProgressPercent(value: number, max: number): number {
  const safeMax = normalizeProgressMax(max)
  const safeValue = Math.min(normalizeProgressValue(value), safeMax)
  return (safeValue / safeMax) * 100
}

/** 格式化四舍五入后的百分比文本（例如 `"62%"`）。 */
export function formatProgressValueText(percent: number): string {
  const clamped = normalizeNumber(percent, 0, 100, 0)
  return `${Math.round(clamped)}%`
}

export interface ProgressControllerHost {
  host: LitElement
}

/**
 * 进度组件公共控制器接口。
 *
 * 注意：`@greypan/js-kit` 的 `definePlugin` 在 `make()` 中使用对象展开，会立即求值固化 getter；
 * 因此所有对外能力均以方法暴露。
 */
export interface ProgressControllerApi {
  /** 读取当前对外暴露的进度值（始终满足 `0 <= value <= max`）。 */
  getValue(): number
  /** 写入原始 `value`（`0..MAX_SAFE`），含脏 attribute 纠偏、更新调度与反射。 */
  setValue(raw: number): void
  /** 读取当前上限值（始终为有限正数，默认 `100`）。 */
  getMax(): number
  /** 写入 `max`，含脏 attribute 纠偏、更新调度与反射。 */
  setMax(raw: number): void
  /** 返回当前百分比（`0..100` 有限浮点数）。 */
  getPercent(): number
  /** 返回四舍五入百分比文本（如 `"62%"`）。 */
  getValueText(): string
  /** 幂等同步宿主 `progressbar` ARIA 属性（生命周期与属性观察也会自动调用）。 */
  syncAria(): void
}

/**
 * 进度组件家族共享的状态与无障碍控制器。
 * 通过 Lit `ReactiveController` 自动托管 `hostConnected` / `hostUpdated` / `hostDisconnected`，
 * 统一处理数值归一化、先写 `value` 后写 `max` 时的延迟夹紧、运行时脏 attribute 纠偏与 ARIA 同步。
 */
export const defineProgressController = () =>
  definePlugin<ProgressControllerApi, ProgressControllerHost>(({ host }) => {
    let rawValue = 0
    let max = PROGRESS_DEFAULT_MAX
    let lastBuiltinLabel: string | null = null
    let ariaObserver: MutationObserver | undefined

    const getValue = (): number => Math.min(rawValue, max)
    const getMax = (): number => max

    const syncAttr = (name: string, expected: string): void => {
      if (host.getAttribute(name) !== expected) {
        host.setAttribute(name, expected)
      }
    }

    const syncAria = (): void => {
      syncAttr('role', 'progressbar')
      syncAttr('aria-valuemin', '0')
      syncAttr('aria-valuemax', String(max))
      syncAttr('aria-valuenow', String(getValue()))

      const builtinLabel = resolveBuiltinLabel('progress')
      const labelledBy = host.getAttribute('aria-labelledby')?.trim()
      const currentLabel = host.getAttribute('aria-label')

      if (labelledBy) {
        if (lastBuiltinLabel !== null && (currentLabel === lastBuiltinLabel || currentLabel === builtinLabel)) {
          host.removeAttribute('aria-label')
        }
        lastBuiltinLabel = null
        return
      }

      if (!currentLabel?.trim() || (lastBuiltinLabel !== null && currentLabel === lastBuiltinLabel)) {
        lastBuiltinLabel = builtinLabel
        syncAttr('aria-label', builtinLabel)
      } else if (currentLabel !== builtinLabel) {
        lastBuiltinLabel = null
      }
    }

    const commitUpdate = (): void => {
      if (rawValue > max) {
        const old = rawValue
        rawValue = max
        host.requestUpdate('value', old)
        syncAttr('value', String(max))
      }
      syncAria()
    }

    const setValue = (raw: number): void => {
      const normalized = normalizeProgressValue(raw)
      if (rawValue === normalized) {
        if (host.hasAttribute('value') && host.getAttribute('value') !== String(normalized)) {
          host.setAttribute('value', String(normalized))
        }
        return
      }
      const old = getValue()
      rawValue = normalized
      host.requestUpdate('value', old)
      syncAttr('value', String(normalized))
    }

    const setMax = (raw: number): void => {
      const normalized = normalizeProgressMax(raw)
      if (max === normalized) {
        if (host.hasAttribute('max') && host.getAttribute('max') !== String(normalized)) {
          host.setAttribute('max', String(normalized))
        }
        return
      }
      const old = max
      max = normalized
      host.requestUpdate('max', old)
      syncAttr('max', String(normalized))
    }

    const getPercent = (): number => computeProgressPercent(getValue(), max)

    const getValueText = (): string => formatProgressValueText(getPercent())

    host.addController({
      hostConnected() {
        syncAria()
        ariaObserver?.disconnect()
        ariaObserver = new MutationObserver(() => {
          syncAria()
        })
        ariaObserver.observe(host, {
          attributes: true,
          attributeFilter: ['aria-label', 'aria-labelledby']
        })
      },
      hostUpdated() {
        commitUpdate()
      },
      hostDisconnected() {
        ariaObserver?.disconnect()
        ariaObserver = undefined
      }
    })

    return {
      getValue,
      setValue,
      getMax,
      setMax,
      getPercent,
      getValueText,
      syncAria
    }
  })
