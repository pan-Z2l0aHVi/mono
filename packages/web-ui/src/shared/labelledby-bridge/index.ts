import { definePlugin } from '@greypan/js-kit'
import type { ReactiveController, ReactiveControllerHost } from 'lit'

type LabelledbyRoot = Document | ShadowRoot

interface LabelledbyReferenceRegistration {
  ids: Set<string>
  onReferenceChange: () => void
  onStylesheetChange: () => void
}

interface LabelledbyRootObserver {
  observer: MutationObserver
  registrations: Set<LabelledbyReferenceRegistration>
  registrationsById: Map<string, Set<LabelledbyReferenceRegistration>>
  onStylesheetLoad: (event: Event) => void
  notifyStylesheetChange: () => void
}

const labelledbyRootObservers = new WeakMap<LabelledbyRoot, LabelledbyRootObserver>()

function escapeId(id: string): string {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id
}

function nodeReferenceIds(node: Node): string[] {
  if (!(node instanceof Element)) return []
  const elements = [node, ...node.querySelectorAll('[id], label[for]')]
  return elements
    .flatMap(element => (element instanceof HTMLLabelElement ? [element.id, element.htmlFor] : [element.id]))
    .filter(Boolean)
}

function isStylesheetElement(element: Element): boolean {
  return (
    element instanceof HTMLStyleElement ||
    (element instanceof HTMLLinkElement && element.relList.contains('stylesheet'))
  )
}

function nodeContainsStylesheet(node: Node): boolean {
  return (
    (node instanceof Element && isStylesheetElement(node)) ||
    (node instanceof Element && node.querySelector('style, link[rel~="stylesheet"]') !== null)
  )
}

function observeLabelledbyReferences(
  root: LabelledbyRoot,
  ids: Set<string>,
  onReferenceChange: () => void,
  onStylesheetChange: () => void
): () => void {
  let shared = labelledbyRootObservers.get(root)

  if (!shared) {
    const registrations = new Set<LabelledbyReferenceRegistration>()
    const registrationsById = new Map<string, Set<LabelledbyReferenceRegistration>>()
    const notifyStylesheetChange = () => registrations.forEach(registration => registration.onStylesheetChange())
    const onStylesheetLoad = (event: Event) => {
      if (event.target instanceof HTMLLinkElement && event.target.relList.contains('stylesheet')) {
        notifyStylesheetChange()
      }
    }

    const observer = new MutationObserver(records => {
      const changedRegistrations = new Set<LabelledbyReferenceRegistration>()
      let stylesheetChanged = false
      const addRegistrationsForId = (id: string | null) => {
        if (!id) return
        registrationsById.get(id)?.forEach(registration => changedRegistrations.add(registration))
      }

      for (const record of records) {
        if (record.type === 'attributes') {
          const element = record.target as Element
          if (record.attributeName === 'id') {
            addRegistrationsForId(record.oldValue)
            addRegistrationsForId(element.id)
          } else if (record.attributeName === 'for' && element instanceof HTMLLabelElement) {
            addRegistrationsForId(record.oldValue)
            addRegistrationsForId(element.htmlFor)
          } else if (['disabled', 'media'].includes(record.attributeName ?? '') && isStylesheetElement(element)) {
            stylesheetChanged = true
          }
        } else if (record.type === 'childList') {
          if (record.target instanceof HTMLStyleElement || record.target instanceof HTMLLinkElement) {
            stylesheetChanged = true
          }
          for (const node of [...record.addedNodes, ...record.removedNodes]) {
            if (nodeContainsStylesheet(node)) stylesheetChanged = true
            for (const id of nodeReferenceIds(node)) addRegistrationsForId(id)
          }
        }
      }

      if (stylesheetChanged) notifyStylesheetChange()
      changedRegistrations.forEach(registration => registration.onReferenceChange())
    })

    shared = {
      observer,
      registrations,
      registrationsById,
      onStylesheetLoad,
      notifyStylesheetChange
    }
    labelledbyRootObservers.set(root, shared)
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['id', 'for', 'disabled', 'media'],
      attributeOldValue: true
    })
    root.addEventListener('load', onStylesheetLoad, true)
  }

  const registration: LabelledbyReferenceRegistration = {
    ids: new Set(ids),
    onReferenceChange,
    onStylesheetChange
  }
  shared.registrations.add(registration)
  for (const id of registration.ids) {
    const registrations = shared.registrationsById.get(id) ?? new Set()
    registrations.add(registration)
    shared.registrationsById.set(id, registrations)
  }

  return () => {
    if (!shared?.registrations.delete(registration)) return
    for (const id of registration.ids) {
      const registrations = shared.registrationsById.get(id)
      registrations?.delete(registration)
      if (registrations?.size === 0) shared.registrationsById.delete(id)
    }
    if (shared.registrations.size === 0) {
      shared.observer.disconnect()
      root.removeEventListener('load', shared.onStylesheetLoad, true)
      labelledbyRootObservers.delete(root)
    }
  }
}

function getLabelledbyIds(idRefs: string | null | undefined): string[] {
  const normalizedIdRefs = idRefs?.trim()
  return normalizedIdRefs ? normalizedIdRefs.split(/\s+/).filter(Boolean) : []
}

function getLabelledbyValueControls(targets: Element[]): Element[] {
  const controls = new Set<Element>()
  for (const target of targets) {
    if (target.matches('input, textarea, select')) controls.add(target)
    target.querySelectorAll('input, textarea, select').forEach(control => controls.add(control))
  }
  return [...controls]
}

function isLabelledbyElementHidden(element: Element): boolean {
  const visibility = getComputedStyle(element).visibility
  if (visibility === 'hidden' || visibility === 'collapse') return true

  let current: Element | null = element
  while (current) {
    const style = getComputedStyle(current)
    if (current.getAttribute('aria-hidden') === 'true' || current.hasAttribute('hidden') || style.display === 'none') {
      return true
    }

    if (current.parentElement) {
      current = current.parentElement
    } else {
      const root = current.getRootNode()
      current = root instanceof ShadowRoot ? root.host : null
    }
  }
  return false
}

function getLabelledbyElementText(
  element: Element,
  includeHidden = false,
  embeddedControlValue = false,
  visited = new Set<Element>()
): string {
  if (visited.has(element)) return ''
  if (!includeHidden && isLabelledbyElementHidden(element)) return ''
  const nextVisited = new Set(visited)
  nextVisited.add(element)

  const ariaLabel = element.getAttribute('aria-label')?.trim()
  if (ariaLabel) return ariaLabel

  if (
    element instanceof HTMLImageElement ||
    element instanceof HTMLAreaElement ||
    (element instanceof HTMLInputElement && element.type === 'image')
  ) {
    const alt = element.getAttribute('alt')
    if (alt !== null) return alt.trim()
  }

  if (element instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(element.type)) {
    const value = element.value.trim()
    if (value) return value
  }

  if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type)) {
    if (embeddedControlValue) return element.checked ? 'on' : 'off'
    const labels = Array.from(element.labels ?? [])
    if (labels.length > 0) {
      return labels
        .map(label => getLabelledbyElementText(label, includeHidden, false, nextVisited))
        .filter(Boolean)
        .join(' ')
    }
    return element.getAttribute('title')?.trim() ?? ''
  }

  if (element instanceof HTMLInputElement && element.type !== 'hidden') {
    if (embeddedControlValue) {
      const value = element.value.trim()
      if (value) return value
    }
    const labels = Array.from(element.labels ?? [])
    if (labels.length > 0) {
      return labels
        .map(label => getLabelledbyElementText(label, includeHidden, false, nextVisited))
        .filter(Boolean)
        .join(' ')
    }
    const value = element.value.trim()
    if (value) return value
  }

  if (element instanceof HTMLTextAreaElement) {
    if (embeddedControlValue) {
      const value = element.value.trim()
      if (value) return value
    }
    const labels = Array.from(element.labels ?? [])
    if (labels.length > 0) {
      return labels
        .map(label => getLabelledbyElementText(label, includeHidden, false, nextVisited))
        .filter(Boolean)
        .join(' ')
    }
    const value = element.value.trim()
    if (value) return value
  }

  if (element instanceof HTMLSelectElement) {
    if (!embeddedControlValue) {
      const labels = Array.from(element.labels ?? [])
      if (labels.length > 0) {
        return labels
          .map(label => getLabelledbyElementText(label, includeHidden, false, nextVisited))
          .filter(Boolean)
          .join(' ')
      }
      return element.getAttribute('title')?.trim() ?? ''
    }

    const selectedOptions = Array.from(element.selectedOptions)
      .map(option => option.label.trim() || option.textContent?.trim() || '')
      .filter(Boolean)
      .join(' ')
    if (selectedOptions) return selectedOptions
  }

  const text = Array.from(element.childNodes)
    .map(node => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
      if (!(node instanceof Element)) return ''
      const isControl =
        node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement
      return getLabelledbyElementText(node, includeHidden, isControl, nextVisited)
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return text || element.getAttribute('title')?.trim() || ''
}

function getLabelledbyAncestors(targets: Element[]): Element[] {
  const ancestors = new Set<Element>()
  for (const target of targets) {
    let current: Element | null = target
    while (current) {
      ancestors.add(current)
      if (current.parentElement) {
        current = current.parentElement
      } else {
        const root = current.getRootNode()
        current = root instanceof ShadowRoot ? root.host : null
      }
    }
  }
  return [...ancestors]
}

export interface LabelledbyBridgeOptions {
  host: HTMLElement
  getIdRefs: () => string | null | undefined
  onChange: () => void
}

export interface LabelledbyBridgeApi {
  /** 运行时是否支持 Element.prototype.ariaLabelledByElements 原生跨根关联。 */
  supportsNativeElements(): boolean
  /** 解析宿主所在根（Document | ShadowRoot）中被引用的目标元素列表。 */
  getTargets(): Element[]
  /** 按 WAI-ARIA AccName 规则计算全部引用目标的文本替代。 */
  getText(): string
  /** 同步根级引用观察、目标子树观察、祖先可见性观察、表单控件值监听与视口监听。 */
  sync(): void
  /**
   * 原生快速路径：当运行时支持 `ariaLabelledByElements` 时直接绑定目标元素引用。
   * 返回是否走了原生路径。
   */
  syncTarget(target: Element | null): boolean
  /** 释放全部观察器与事件监听（在 disconnectedCallback 中调用）。 */
  disconnect(): void
}

/**
 * 跨 Shadow DOM 的 `aria-labelledby` 桥接原语：
 * 1. 原生快速路径：支持 `ariaLabelledByElements` 时通过 `syncTarget()` 直接关联跨根元素引用。
 * 2. 文本镜像路径：通过 `getText()` 计算可访问名称，供阴影内镜像节点或 `aria-label` 回退使用，
 *    并共享每根 WeakMap 观察器追踪延迟插入、id/for 改绑、样式表与祖先可见性、控件值变化。
 */
export function defineLabelledbyBridge() {
  return definePlugin<LabelledbyBridgeApi, LabelledbyBridgeOptions>(options => {
    const { host, getIdRefs, onChange } = options

    let targetObserver: MutationObserver | null = null
    let releaseReferences: (() => void) | null = null
    let ancestorObserver: MutationObserver | null = null
    let observedRoot: Node | null = null
    let observedReferenceIds = ''
    let observedTargets: Element[] = []
    let observedMutationTargets: Element[] = []
    let observedValueControls: Element[] = []
    let observedAncestors: Element[] = []
    let observedText = ''
    let observedWindow: Window | null = null

    const supportsNativeElements = (): boolean =>
      typeof Element !== 'undefined' && 'ariaLabelledByElements' in Element.prototype

    const resolveTargets = (root: LabelledbyRoot | null = null): Element[] => {
      const scope = root ?? host.getRootNode()
      if (!(scope instanceof Document || scope instanceof ShadowRoot)) return []

      return getLabelledbyIds(getIdRefs())
        .map(id => scope.querySelector(`#${escapeId(id)}`))
        .filter((element): element is Element => element !== null)
    }

    const getText = (): string =>
      resolveTargets()
        .map(element => getLabelledbyElementText(element, isLabelledbyElementHidden(element)))
        .filter(Boolean)
        .join(' ')

    const onViewportChange = () => {
      onChange()
    }

    const onValueChange = () => {
      if (getText() !== observedText) onChange()
    }

    const sync = () => {
      const root = host.getRootNode()
      const scope = root instanceof Document || root instanceof ShadowRoot ? root : null
      const ids = new Set(getLabelledbyIds(getIdRefs()))
      const referenceIds = [...ids].join('\u0000')
      const targets = scope ? resolveTargets(scope) : []
      const valueControls = getLabelledbyValueControls(targets)
      const mutationTargets = new Set(targets)

      for (const control of valueControls) {
        if (
          control instanceof HTMLInputElement ||
          control instanceof HTMLTextAreaElement ||
          control instanceof HTMLSelectElement
        ) {
          Array.from(control.labels ?? []).forEach(label => mutationTargets.add(label))
        }
      }

      const nextMutationTargets = [...mutationTargets]
      const ancestors = getLabelledbyAncestors(nextMutationTargets)
      const sameMutationTargets =
        nextMutationTargets.length === observedMutationTargets.length &&
        nextMutationTargets.every((target, index) => target === observedMutationTargets[index])
      const sameValueControls =
        valueControls.length === observedValueControls.length &&
        valueControls.every((control, index) => control === observedValueControls[index])
      const sameAncestors =
        ancestors.length === observedAncestors.length &&
        ancestors.every((ancestor, index) => ancestor === observedAncestors[index])
      const rootChanged = root !== observedRoot
      const nextWindow = ids.size > 0 && host.isConnected ? host.ownerDocument.defaultView : null

      if (nextWindow !== observedWindow) {
        observedWindow?.removeEventListener('resize', onViewportChange)
        observedWindow = nextWindow
        observedWindow?.addEventListener('resize', onViewportChange)
      }

      if (rootChanged || referenceIds !== observedReferenceIds) {
        releaseReferences?.()
        releaseReferences = null
        observedRoot = root
        observedReferenceIds = referenceIds

        if (host.isConnected && scope && ids.size > 0) {
          releaseReferences = observeLabelledbyReferences(
            scope,
            ids,
            () => onChange(),
            () => {
              if (getText() !== observedText) onChange()
            }
          )
        }
      }

      if (rootChanged || !sameMutationTargets) {
        targetObserver?.disconnect()
        targetObserver = null
        observedTargets = targets
        observedMutationTargets = nextMutationTargets

        if (host.isConnected && nextMutationTargets.length > 0) {
          targetObserver = new MutationObserver(() => {
            const currentValueControls = getLabelledbyValueControls(observedTargets)
            const controlsChanged =
              currentValueControls.length !== observedValueControls.length ||
              currentValueControls.some((control, index) => control !== observedValueControls[index])
            if (controlsChanged || getText() !== observedText) onChange()
          })

          for (const target of nextMutationTargets) {
            // button/submit/reset 的 value IDL 在 default mode，property 赋值会反射到 value attribute。
            targetObserver.observe(target, {
              subtree: true,
              childList: true,
              characterData: true,
              attributes: true,
              attributeFilter: [
                'aria-label',
                'alt',
                'value',
                'title',
                'type',
                'aria-hidden',
                'hidden',
                'class',
                'style'
              ]
            })
          }
        }
      }

      if (rootChanged || !sameValueControls) {
        observedValueControls.forEach(control => {
          control.removeEventListener('input', onValueChange)
          control.removeEventListener('change', onValueChange)
        })
        observedValueControls = valueControls
        if (host.isConnected) {
          valueControls.forEach(control => {
            control.addEventListener('input', onValueChange)
            control.addEventListener('change', onValueChange)
          })
        }
      }

      if (rootChanged || !sameAncestors) {
        ancestorObserver?.disconnect()
        ancestorObserver = null
        observedAncestors = ancestors

        if (host.isConnected && ancestors.length > 0) {
          ancestorObserver = new MutationObserver(() => {
            if (getText() !== observedText) onChange()
          })
          for (const ancestor of ancestors) {
            ancestorObserver.observe(ancestor, {
              attributes: true,
              attributeFilter: ['aria-hidden', 'hidden', 'class', 'style']
            })
          }
        }
      }

      observedText = getText()
    }

    const syncTarget = (target: Element | null): boolean => {
      if (!supportsNativeElements() || !target) return false
      const targets = resolveTargets()
      target.ariaLabelledByElements = targets.length > 0 ? targets : null
      return true
    }

    const disconnect = () => {
      targetObserver?.disconnect()
      releaseReferences?.()
      ancestorObserver?.disconnect()
      targetObserver = null
      releaseReferences = null
      ancestorObserver = null
      observedWindow?.removeEventListener('resize', onViewportChange)
      observedWindow = null
      observedRoot = null
      observedReferenceIds = ''
      observedTargets = []
      observedMutationTargets = []
      observedValueControls.forEach(control => {
        control.removeEventListener('input', onValueChange)
        control.removeEventListener('change', onValueChange)
      })
      observedValueControls = []
      observedAncestors = []
      observedText = ''
    }

    return {
      supportsNativeElements,
      getTargets: () => resolveTargets(),
      getText,
      sync,
      syncTarget,
      disconnect
    }
  })
}

export interface LabelledbyControllerOptions {
  readonly getIdRefs: () => string | null | undefined
  /** 可选：宿主更新后自动调用原生 `ariaLabelledByElements` 绑定目标。 */
  readonly getTarget?: () => Element | null
  readonly onChange?: () => void
}

/** 把 `defineLabelledbyBridge` 接入 Lit 生命周期，组件无需手工在 connected/updated/disconnected 接线。 */
export class LabelledbyController implements ReactiveController {
  private readonly _bridge: LabelledbyBridgeApi

  constructor(
    host: HTMLElement & ReactiveControllerHost,
    private readonly options: LabelledbyControllerOptions
  ) {
    this._bridge = defineLabelledbyBridge().make({
      host,
      getIdRefs: options.getIdRefs,
      onChange: options.onChange ?? (() => host.requestUpdate())
    })
    host.addController(this)
  }

  hostConnected() {
    this._bridge.sync()
  }

  hostUpdated() {
    this._bridge.sync()
    if (this.options.getTarget) {
      this._bridge.syncTarget(this.options.getTarget())
    }
  }

  hostDisconnected() {
    this._bridge.disconnect()
  }

  getText(): string {
    return this._bridge.getText()
  }
}
