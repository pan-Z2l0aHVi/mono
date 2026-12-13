import { definePlugin } from '@greypan/js-kit'
import type { ReactiveController, ReactiveControllerHost } from 'lit'

// Lit 官方 mixin 签名需要构造器接受任意参数（paramCount 各异的子类构造器都要能赋给
// 基座）；never[] 变体在 extends 链上会丢失 Lit 静态侧类型。any 收敛在这个类型别名内。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Constructor<T = object> = new (...args: any[]) => T

type FormSubmissionValue = File | FormData | string | null
type FormStateValue = File | FormData | string | null

interface FormAssociationHost extends HTMLElement, ReactiveControllerHost {
  /** Lit 的更新窗口判据：反射属性触发的回调落在本轮 performUpdate 之内时为 true。 */
  isUpdatePending: boolean
}

export interface FormAssociationOptions<State = undefined> {
  readonly initialize?: () => void
  readonly getState?: () => State
  readonly setState?: (state: State) => void
  readonly copyState?: (state: State) => State
  readonly getFormValue?: () => FormSubmissionValue
  readonly getFormState?: () => FormStateValue
  readonly restoreState?: (state: FormStateValue) => void
  readonly isStateManaged?: () => boolean
  readonly syncValidity?: (internals: ElementInternals) => void
  readonly onDisabledChange?: (disabled: boolean) => void
  /** 仅文本输入类组件 opt-in：将表单禁用态反射到宿主 `data-form-disabled` attribute。 */
  readonly reflectFormDisabled?: boolean
}

interface FormAssociationLifecycle {
  connect(): void
  sync(): void
  reset(): void
  restore(state: FormStateValue): void
  setDisabled(disabled: boolean): void
  isFormDisabled(): boolean
  getInternals(): ElementInternals | undefined
}

const formLifecycles = new WeakMap<HTMLElement, FormAssociationLifecycle>()

/**
 * 把原生 input 的 ValidityState 转发为 ElementInternals 的校验状态。
 * flagNames 是控件自己声明的校验契约（input 转发文本类 5 项、input-number
 * 转发范围类 4 项），这里只收敛 guard / valid 判定 / setValidity 接线。
 * disabled 元素被约束验证豁免，必须上报干净状态；isDisabled 传入控件的
 * 组合禁用态（含 formDisabled），因为 formDisabledCallback 触发时原生
 * input 的 disabled 属性可能尚未重渲染，不能依赖 input.validity.valid。
 */
export function forwardInputValidity(
  internals: ElementInternals,
  input: HTMLInputElement | HTMLTextAreaElement,
  flagNames: readonly (keyof ValidityStateFlags)[],
  isDisabled = false
): void {
  if (typeof internals.setValidity !== 'function') return
  if (isDisabled || input.validity.valid) {
    internals.setValidity({})
    return
  }
  const flags: ValidityStateFlags = {}
  for (const name of flagNames) {
    if (input.validity[name]) flags[name] = true
  }
  internals.setValidity(flags, input.validationMessage, input)
}

/**
 * 承接原生 custom element 表单生命周期，值序列化与校验语义仍由各控件组件自己表达。
 */
function createFormAssociationLifecycle<State>(host: FormAssociationHost, options: FormAssociationOptions<State>) {
  return definePlugin((): FormAssociationLifecycle => {
    let internals: ElementInternals | undefined
    let initialState: State | undefined
    let initialized = false
    let formDisabled = false
    const copyState = options.copyState ?? (state => state)

    const sync = () => {
      if (!internals) return
      if (options.getFormValue || options.getFormState) {
        internals.setFormValue?.(options.getFormValue?.() ?? null, options.getFormState?.() ?? null)
      }
      options.syncValidity?.(internals)
    }

    return {
      connect() {
        if (!internals) internals = host.attachInternals()
        if (!initialized) {
          options.initialize?.()
          if (options.getState) {
            initialState = copyState(options.getState())
          }
          initialized = true
        }
        sync()
      },
      sync,
      reset() {
        if (!initialized || !options.getState || !options.setState || options.isStateManaged?.()) return
        options.setState(copyState(initialState as State))
        sync()
      },
      restore(state) {
        if (!options.restoreState || options.isStateManaged?.()) return
        options.restoreState(state)
        sync()
      },
      setDisabled(disabled) {
        if (formDisabled === disabled) return
        formDisabled = disabled
        if (options.reflectFormDisabled) {
          host.toggleAttribute('data-form-disabled', disabled)
        }
        sync()
        if (host.isUpdatePending) {
          /*
           * 宿主 disabled 的反射会同步触发 formDisabledCallback，那一轮 render 已经读过旧值；
           * 而 Lit 在 isUpdatePending 为 true 时会丢掉 requestUpdate()（reactive-element 2.1.2
           * 的 requestUpdate 尾部判据），控件就会停在旧禁用态且再无渲染。等本轮更新结束再排一次。
           */
          queueMicrotask(() => {
            host.requestUpdate()
            sync()
          })
        } else {
          host.requestUpdate()
        }
        options.onDisabledChange?.(disabled)
      },
      isFormDisabled: () => formDisabled,
      getInternals: () => internals
    }
  }).make()
}

/**
 * 表单关联元素 mixin：安装 `formAssociated` 与三个生命周期回调。
 *
 * 生命周期实现收敛在 FormAssociationController 内，通过模块级 WeakMap 关联宿主实例，
 * 不在 DOM 节点上挂载内部属性。这是字段组合（mixin），不是共享基类：除回调接线外不继承任何实现。
 */
export function FormAssociated<T extends Constructor<HTMLElement>>(superClass: T) {
  class FormAssociatedElement extends superClass {
    static formAssociated = true

    formResetCallback(): void {
      formLifecycles.get(this)?.reset()
    }

    formDisabledCallback(disabled: boolean): void {
      formLifecycles.get(this)?.setDisabled(disabled)
    }

    formStateRestoreCallback(state: File | FormData | string | null): void {
      formLifecycles.get(this)?.restore(state)
    }
  }
  return FormAssociatedElement
}

/** 将原生表单生命周期插件接入宿主，并通过 WeakMap 与 FormAssociated mixin 接线。 */
export class FormAssociationController<State = undefined> implements ReactiveController {
  private readonly _lifecycle: FormAssociationLifecycle

  constructor(host: FormAssociationHost, options: FormAssociationOptions<State> = {}) {
    this._lifecycle = createFormAssociationLifecycle(host, options)
    host.addController(this)
    formLifecycles.set(host, this._lifecycle)
  }

  hostConnected() {
    this._lifecycle.connect()
  }

  hostUpdated() {
    this._lifecycle.sync()
  }

  sync(): void {
    this._lifecycle.sync()
  }

  isFormDisabled(): boolean {
    return this._lifecycle.isFormDisabled()
  }

  getInternals(): ElementInternals | undefined {
    return this._lifecycle.getInternals()
  }
}
