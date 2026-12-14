/**
 * 跟踪宿主的内容盒行内尺寸（可用行内空间）。
 *
 * 用途是「渲染结果必须按容器宽度算」的组件：中间省略的切点由可用空间决定，而容器宽度
 * 只由外部布局给出，组件自己算不出来。观察宿主本身即可——宿主的内容盒就是它的可用行内
 * 空间，不需要再往里指定子元素。
 *
 * 口径取 `contentRect.width` 而不是 `clientWidth`：后者是整数，最多丢掉 1px；中间省略
 * 是在预算边界上取最长前缀的，少给 1px 会让最后被选中的那个簇贴边溢出，而多算 1px 则
 * 是白白丢掉一个字符。
 */
import type { LitElement, ReactiveController, ReactiveControllerHost } from 'lit'

import { observeInlineSize } from '@/shared/resize-observer'

type WidthHost = ReactiveControllerHost & LitElement

/** 把宿主内容盒的行内尺寸变化报给宿主。 */
export class ElementWidthController implements ReactiveController {
  private unobserve: (() => void) | undefined

  constructor(
    private readonly host: WidthHost,
    private readonly notify: (width: number) => void
  ) {
    host.addController(this)
  }

  /*
   * 只接断开/重连：观察目标是宿主自己，它不会像查询出来的子元素那样在渲染之间被换掉，
   * 因此不需要 hostUpdated 补挂。断开时观察被拆掉，重连必须接回来，否则组件被移出
   * 文档再放回去之后宽度就再也不会更新。
   */
  hostConnected() {
    this.unobserve?.()
    this.unobserve = observeInlineSize(this.host, this.notify, { box: 'content-box' })
  }

  hostDisconnected() {
    this.unobserve?.()
    this.unobserve = undefined
  }
}
