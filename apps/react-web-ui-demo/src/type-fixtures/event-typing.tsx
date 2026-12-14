import type { WebUiDialog, WebUiEventName, WebUiSegmented, WebUiSwitch } from '@greypan/web-ui'
import { type CSSProperties, type JSX, useRef, useState } from 'react'

// React 事件与样式类型回归护栏：锁定「宿主化 $events + HTMLAttributes + WebUiCSSProperties」类型契约的关键场景，
// 随每次 `vp check`（oxlint 类型感知）被检查。
// 正向断言验证精确推导；`@ts-expect-error` 负向断言验证未知属性/事件/别名/非 `--wui-*` 样式键被拒绝。
function consume(..._values: unknown[]): void {}

export function EventTypingFixture() {
  const segmentedRef = useRef<WebUiSegmented>(null)
  const switchRef = useRef<WebUiSwitch>(null)
  const dialogRef = useRef<WebUiDialog>(null)
  const [collapseOpen, setCollapseOpen] = useState(false)

  // `$events` 中声明的 kebab-case event name 可赋值；其他 string 被拒绝。
  const dialogOpenChangeEventName: WebUiEventName<WebUiDialog> = 'open-change'
  consume(dialogOpenChangeEventName)
  // @ts-expect-error web-ui-dialog 未声明 invalid-event
  const invalidDialogEventName: WebUiEventName<WebUiDialog> = 'invalid-event'
  consume(invalidDialogEventName)

  // `style` 属性类型端到端锚定到 JSX.IntrinsicElements，支持标准 CSSProperties 与 `--wui-*` 自定义属性。
  type BadgeStyle = JSX.IntrinsicElements['web-ui-badge']['style']
  const plainStyle: CSSProperties = { color: 'red' }
  const assignablePlainStyle: BadgeStyle = plainStyle
  const assignableWuiStringStyle: BadgeStyle = { '--wui-badge-size': '24px', color: 'red' }
  const assignableWuiNumberStyle: BadgeStyle = { '--wui-badge-size': 24 }
  // @ts-expect-error 非 --wui-* 自定义属性不应被 WebUiCSSProperties 放行
  const invalidCustomVarStyle: BadgeStyle = { '--other-var': '1px' }
  // @ts-expect-error --wui-* 自定义属性值仅允许 string | number | undefined，不接受 boolean
  const invalidWuiValueStyle: BadgeStyle = { '--wui-badge-size': true }
  consume(
    assignablePlainStyle,
    assignableWuiStringStyle,
    assignableWuiNumberStyle,
    invalidCustomVarStyle,
    invalidWuiValueStyle
  )

  return (
    <>
      {/* 1a. 标准事件 currentTarget 收窄到 host，value/checked 精确推导 */}
      <web-ui-segmented
        onInput={e => {
          const value: string = e.currentTarget.value
          consume(value)
        }}
      />
      <web-ui-switch
        onChange={e => {
          const checked: boolean = e.currentTarget.checked
          consume(checked)
        }}
      />

      {/* 1b. React SyntheticEvent 的 target 遵循原生语义（EventTarget），不承诺为组件实例 */}
      <web-ui-segmented
        onInput={e => {
          const ct: WebUiSegmented = e.currentTarget
          consume(ct)
          // @ts-expect-error target 是 EventTarget，不是组件实例
          const t: WebUiSegmented = e.target
          consume(t)
        }}
      />

      {/* 1c. 无 $events 的组件仍支持原生 click/focus 绑定 */}
      <web-ui-button onClick={() => {}} onFocus={() => {}} />

      {/* 2. kebab-case 自定义事件精确 detail，target/currentTarget 收窄到 host */}
      <web-ui-dialog
        noEscapeClose
        footerOrientation="horizontal"
        onopen-change={e => {
          const open: boolean = e.detail.open
          const host: WebUiDialog = e.currentTarget
          consume(open)
          consume(host)
        }}
      />
      <web-ui-collapse open={collapseOpen} onopen-change={e => setCollapseOpen(e.detail.open)} keep-mounted>
        <button>Trigger</button>
        <div slot="content">Content</div>
      </web-ui-collapse>

      {/* 3. 具体 Custom Element ref */}
      <web-ui-segmented ref={segmentedRef} />
      <web-ui-switch ref={switchRef} />
      <web-ui-dialog ref={dialogRef} />

      {/* 4a. 未知属性被拒绝 */}
      {/* @ts-expect-error foo 不是 web-ui-button 的合法属性 */}
      <web-ui-button foo="bar">A</web-ui-button>

      {/* 4b. 未知事件名被拒绝 */}
      {/* @ts-expect-error onFoo 不是合法事件绑定 */}
      <web-ui-button onFoo={() => {}}>A</web-ui-button>

      {/* 4c. lowercase 标准事件别名不在类型面上，oninput 被拒绝 */}
      {/* @ts-expect-error oninput 不在类型面上，标准事件用 onInput */}
      <web-ui-input oninput={() => {}} />

      {/* 4d. 属性类型错误被拒绝 */}
      {/* @ts-expect-error value 是 string，不接受 number */}
      <web-ui-segmented value={123} />
    </>
  )
}
