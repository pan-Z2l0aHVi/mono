import type { LitElement } from 'lit'
import { property } from 'lit/decorators.js'

import { normalizeNumber } from '@/shared/normalize'

/**
 * Floating UI anchored overlay 组件共享的 placement 白名单。
 *
 * 12 个方向成员相同、声明顺序在各组件间有差异；normalizeLiteral 只做
 * 成员判定，顺序不参与语义，因此这里以稳定顺序单源化，组件统一从这里取。
 */
export const FLOATING_PLACEMENTS = [
  'top',
  'top-start',
  'top-end',
  'bottom',
  'bottom-start',
  'bottom-end',
  'left',
  'left-start',
  'left-end',
  'right',
  'right-start',
  'right-end'
] as const

export type FloatingPlacement = (typeof FLOATING_PLACEMENTS)[number]

/**
 * overlay 触发方式词表。
 *
 * `trigger` 是逗号或空格分隔的集合，不是单值枚举：「悬停和键盘聚焦都能开」是真实需求，
 * 用单值表达同样的空间要拆成十几种字面量。这里只负责把取值规范化；
 * 手势路由、计时与开合状态机见 `trigger-controller.ts`。
 */

export const OVERLAY_TRIGGER_GESTURES = ['click', 'hover', 'focus'] as const

export type OverlayTriggerGesture = (typeof OVERLAY_TRIGGER_GESTURES)[number]

export const OVERLAY_TRIGGER_MODES = [...OVERLAY_TRIGGER_GESTURES, 'none'] as const

export type OverlayTriggerMode = (typeof OVERLAY_TRIGGER_MODES)[number]

const warnedValues = new Set<string>()

function warn(message: string) {
  if (typeof import.meta.env !== 'undefined' && import.meta.env.DEV) console.warn(`[web-ui] ${message}`)
}

function isTriggerMode(value: string): value is OverlayTriggerMode {
  return (OVERLAY_TRIGGER_MODES as readonly string[]).includes(value)
}

/**
 * 规范化为逗号分隔的规范串：未知 token 丢弃、重复去除、按声明顺序输出。
 *
 * `none` 与手势互斥：它的语义是「只接受程序式开关」，与并存的手势矛盾，取严的一侧。
 * 空集合回退到 `fallback`，所以 `trigger=""` 读作「没写」而不是「没有手势」——
 * 要没有手势写 `none`。
 *
 * 只接受字符串：这是 attribute/property 的统一写法，数组与旧字面量（`manual` 等）
 * 一律当作未知 token 忽略。
 */
export function normalizeTriggerSet(value: unknown, fallback: readonly OverlayTriggerGesture[]): string {
  if (typeof value !== 'string') return fallback.join(',')
  const tokens = value
    .split(/[\s,]+/u)
    .map(token => token.trim().toLowerCase())
    .filter(Boolean)
  if (tokens.length === 0) return fallback.join(',')

  const unknown = tokens.filter(token => !isTriggerMode(token))
  if (unknown.length > 0 && !warnedValues.has(`unknown:${value}`)) {
    warnedValues.add(`unknown:${value}`)
    warn(
      `trigger 忽略未知取值 ${unknown.map(token => `"${token}"`).join(', ')}。可用取值：${OVERLAY_TRIGGER_MODES.join(', ')}。`
    )
  }

  const known = new Set(tokens.filter(isTriggerMode))
  if (known.has('none')) {
    if (known.size > 1 && !warnedValues.has(`none-conflict:${value}`)) {
      warnedValues.add(`none-conflict:${value}`)
      warn('trigger 的 "none" 与其他手势互斥，本次按 "none" 处理。')
    }
    return 'none'
  }

  const gestures = OVERLAY_TRIGGER_GESTURES.filter(gesture => known.has(gesture))
  return gestures.length > 0 ? gestures.join(',') : fallback.join(',')
}

/** 规范串里是否含某个手势。 */
export function hasTriggerGesture(trigger: string, gesture: OverlayTriggerGesture): boolean {
  return trigger.split(',').includes(gesture)
}

/** 是否处于「只接受程序式开关」模式。 */
export function isTriggerNone(trigger: string): boolean {
  return trigger === 'none'
}

// Lit 官方 mixin 签名需要构造器接受任意参数（理由同 form-association 的同名别名）。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Constructor<T = object> = new (...args: any[]) => T

/** hover 计时的延迟属性面：trigger-controller 直读宿主的这两个值。 */
export interface OverlayDelayHost {
  showDelay: number
  hideDelay: number
}

/**
 * `show-delay` / `hide-delay` 属性声明（tooltip / popover / dropdown / select /
 * autocomplete 五家逐字一致）：normalizeNumber 钳到 0..5000，默认 200 / 100。
 *
 * 以 mixin 字段组合下放，组件不再逐家复制访问器对；除这两个属性外不继承任何实现。
 * controller 经 `policy.host` 直读，policy 上不再有 getShowDelay / getHideDelay。
 */
export function defineOverlayDelayProps<T extends Constructor<LitElement>>(superClass: T) {
  class OverlayDelayPropsElement extends superClass {
    @property({ type: Number, attribute: 'show-delay' })
    get showDelay(): number {
      return this._showDelay
    }
    set showDelay(v: number) {
      const old = this._showDelay
      this._showDelay = normalizeNumber(v, 0, 5000, 200)
      this.requestUpdate('showDelay', old)
    }
    private _showDelay = 200

    @property({ type: Number, attribute: 'hide-delay' })
    get hideDelay(): number {
      return this._hideDelay
    }
    set hideDelay(v: number) {
      const old = this._hideDelay
      this._hideDelay = normalizeNumber(v, 0, 5000, 100)
      this.requestUpdate('hideDelay', old)
    }
    private _hideDelay = 100
  }
  return OverlayDelayPropsElement as T & Constructor<OverlayDelayHost>
}
