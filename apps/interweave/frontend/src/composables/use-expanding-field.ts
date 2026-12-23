import { bindExpandingField } from '@greypan/browser-kit/expanding-field'
import { onScopeDispose, watch, type Ref } from 'vue'

/**
 * 工具条里「展开式字段」（通常是搜索框）的开关策略（Vue composable 薄包装）。
 *
 * 焦点、外点、Escape 与容器内同级控件点击收尾逻辑由 `@greypan/browser-kit/expanding-field` 的 `bindExpandingField`
 * 统一承载；本 composable 仅负责将 Vue 模板 `Ref` 桥接到绑定器，并在字段展开挂载后
 * 推迟一帧调用 `focus()`（等待 Lit shadow DOM 内原生 input 就绪）。
 */
export interface ExpandingFieldRefs {
  /** 展开态的字段（可聚焦元素）。收起后为 undefined。 */
  field: Ref<HTMLElement | undefined>
  /** 收纳字段与同级控件的容器；按在它里面视为「用户还在这个字段的上下文里」。 */
  controls: Ref<HTMLElement | undefined>
  /** 收起字段。由调用方决定是改本地状态还是往上 emit。 */
  close: () => void
  /** Escape 关闭字段后的焦点收尾（仅键盘 Escape 路径触发，不影响失焦或点击外部）。 */
  onEscapeClose?: () => void
}

export function useExpandingField({ field, controls, close, onEscapeClose }: ExpandingFieldRefs) {
  const handle = bindExpandingField({
    close,
    onEscapeClose
  })

  watch(
    controls,
    (element, _previous, onCleanup) => {
      handle.attachControls(element)
      onCleanup(() => {
        handle.attachControls(null)
      })
    },
    { flush: 'post', immediate: true }
  )

  watch(
    field,
    (element, _previous, onCleanup) => {
      handle.attachField(element)
      if (!element) return
      /*
       * 字段出现即意味着「展开」，展开态必须能直接输入。
       * 组件（Lit）自己的 shadow 内的原生 input 要到它更新完才存在，同一 tick 调 focus() 会空转，
       * 所以放到下一帧；期间搜索若已收起，就别再动焦点。
       */
      const focusFrame = requestAnimationFrame(() => element.focus())
      onCleanup(() => {
        cancelAnimationFrame(focusFrame)
        handle.attachField(null)
      })
    },
    { flush: 'post', immediate: true }
  )

  onScopeDispose(() => {
    handle.dispose()
  })
}
