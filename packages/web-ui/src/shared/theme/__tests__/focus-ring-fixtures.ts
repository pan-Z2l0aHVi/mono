import '@/components/autocomplete'
import '@/components/combobox'
import '@/components/input'
import '@/components/input-number'
import '@/components/option'
import '@/components/textarea'
import '@/components/theme'

import type { WebUiAutocomplete } from '@/components/autocomplete'
import type { WebUiCombobox } from '@/components/combobox'
import type { WebUiInput } from '@/components/input'
import type { WebUiInputNumber } from '@/components/input-number'
import type { WebUiTextarea } from '@/components/textarea'
import type { FieldVariant } from '@/shared/field-variant'

/**
 * focus ring 过渡契约的公共夹具与观察函数。
 *
 * 供 `reduced-motion.browser.spec.ts` 使用（`browser-reduced-motion` project，
 * Playwright `reducedMotion: 'reduce'`，走系统偏好）：断言系统偏好下 focus ring 过渡不启动，
 * 并用显式 `motion=full` 对照组证明观察函数本身能采到过渡。
 */

export type FixtureElement = WebUiInput | WebUiTextarea | WebUiAutocomplete | WebUiCombobox | WebUiInputNumber

export type Fixture = {
  tag: string
  innerSelector: string
  create: () => FixtureElement
}

export const fixtures: Fixture[] = [
  {
    tag: 'web-ui-input',
    innerSelector: '.wui-input-inner',
    create: (): WebUiInput => document.createElement('web-ui-input')
  },
  {
    tag: 'web-ui-textarea',
    innerSelector: '.wui-textarea-inner',
    create: (): WebUiTextarea => document.createElement('web-ui-textarea')
  },
  {
    tag: 'web-ui-autocomplete',
    // 默认 trigger 是 shadow 内的 web-ui-input，focus ring 落在它自己的 .wui-input-inner 上
    innerSelector: '.wui-input-inner',
    create: () => {
      const el = document.createElement('web-ui-autocomplete')
      el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
      return el
    }
  },
  {
    tag: 'web-ui-combobox',
    innerSelector: '.combobox-control',
    create: (): WebUiCombobox => {
      const el = document.createElement('web-ui-combobox')
      el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
      return el
    }
  },
  {
    tag: 'web-ui-input-number',
    innerSelector: '.wui-input-inner',
    create: (): WebUiInputNumber => document.createElement('web-ui-input-number')
  }
]

/**
 * 跨 shadow root 解析 focus ring 宿主与原生 input。
 *
 * autocomplete 的 `::after` focus ring 在默认 trigger（shadow 内的 web-ui-input）里，
 * 直接 `querySelector` 穿不进那层 shadow root；同层的原生 input 同理。
 */
function queryDeep<T extends HTMLElement>(root: ParentNode, selector: string): T | null {
  const direct = root.querySelector<T>(selector)
  if (direct) return direct

  for (const element of Array.from(root.querySelectorAll('*'))) {
    const nested = element.shadowRoot ? queryDeep<T>(element.shadowRoot, selector) : null
    if (nested) return nested
  }
  return null
}

export function resolveInner(host: HTMLElement, innerSelector: string): HTMLElement {
  return queryDeep<HTMLElement>(host.shadowRoot!, innerSelector)!
}

/**
 * 强制一次样式重算（`getBoundingClientRect()` 先算样式再取几何）。
 *
 * **必须在聚焦之前调用**：`::after` 从未参与样式计算时，聚焦引起的样式变更
 * **没有 before-change style**，CSS 过渡不会启动。b6 实测（`web-ui-input`，同一用例形态）：
 *
 * | 聚焦前的准备 | 聚焦后 `getAnimations()` |
 * | --- | --- |
 * | 什么都不做 | `[]` |
 * | `await waitForFrame()` ×1 | `[]`（冷页面）／有（热页面） |
 * | `await waitForFrame()` ×2 | 有 |
 * | `getComputedStyle(inner, '::after').transitionProperty` | 有 |
 * | 本函数 | 有 |
 *
 * 第二行说明"只等一帧"不可靠：rAF 回调在同一帧的样式重算**之前**执行，冷页面首帧尤其如此。
 * 第四行说明 `getComputedStyle()` 本身**不**触发重算，必须读一个属性才触发 ——
 * 原用例里那次 `getComputedStyle(inner, '::after')` 一直以此为代价顺带承担着 flush 职责。
 * 这里只用本函数的副作用做同步 flush、**不作断言**。
 */
export function flushStyles(el: HTMLElement): void {
  el.getBoundingClientRect()
}

export async function mountField(
  fixture: Fixture,
  { variant, motion }: { variant: FieldVariant; motion?: string }
): Promise<{ host: FixtureElement; inner: HTMLElement }> {
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', 'light')
  if (motion !== undefined) theme.setAttribute('motion', motion)
  document.body.append(theme)

  const host = fixture.create()
  host.setAttribute('variant', variant)
  theme.append(host)
  await host.updateComplete

  const inner = resolveInner(host, fixture.innerSelector)
  flushStyles(inner)
  return { host, inner }
}

/** 聚焦原生 input，并推进一帧让过渡进入运行态。 */
export async function focusAndSettle(host: FixtureElement, inner: HTMLElement): Promise<void> {
  const nativeField =
    queryDeep<HTMLElement>(inner, 'input, textarea') ?? queryDeep<HTMLElement>(host.shadowRoot!, 'input, textarea')
  nativeField?.dispatchEvent(new FocusEvent('focus'))
  await host.updateComplete
  await new Promise(resolve => requestAnimationFrame(resolve))
}

/**
 * 聚焦后 `::after` 上启动的 focus ring 过渡（`box-shadow`）。
 * 用 Web Animations API 观察"过渡真的被启动"，而不是读 `transition` 声明或 computed style
 * （契约化重构判据；也是仓内既有范式）。
 */
export function findFocusRingTransition(inner: HTMLElement): CSSTransition | undefined {
  return inner
    .getAnimations({ subtree: true })
    .map(animation => animation as CSSTransition)
    .find(animation => {
      const effect = animation.effect as KeyframeEffect | null
      return (
        effect?.pseudoElement === '::after' && effect.target === inner && animation.transitionProperty === 'box-shadow'
      )
    })
}
