import axe, { type ElementContext, type Result, type RuleObject, type RunOptions } from 'axe-core'

export type A11yAuditProfile = 'component' | 'page'

export interface A11yAuditOptions {
  /**
   * - `component`：单组件或局部容器冒烟，默认关闭页面级地标规则（`region` / `page-has-heading-one` /
   *   `landmark-one-main`）与 `color-contrast`。
   * - `page`：应用级外壳/页面冒烟，保留地标与标题层级规则，默认仅关闭 `color-contrast`。
   *
   * 两个 profile 均默认关闭 `color-contrast`，避免在结构性无障碍回归测试中因设计系统或品牌主色
   * 的有意对比度权衡产生持续误报；需要严格校验对比度时，可另行开启或通过 `runOptions` 覆盖。
   */
  readonly profile?: A11yAuditProfile
  readonly disabledRules?: readonly string[]
  readonly enabledRules?: readonly string[]
  readonly runOptions?: RunOptions
}

const DEFAULT_DISABLED_RULES: Record<A11yAuditProfile, readonly string[]> = {
  component: ['color-contrast', 'region', 'page-has-heading-one', 'landmark-one-main'],
  page: ['color-contrast']
}

function buildRulesMap(
  profile: A11yAuditProfile,
  disabledRules: readonly string[],
  enabledRules: readonly string[],
  runOptionRules?: RuleObject
): RuleObject {
  const rules: RuleObject = {}
  for (const id of DEFAULT_DISABLED_RULES[profile]) {
    rules[id] = { enabled: false }
  }
  for (const id of disabledRules) {
    rules[id] = { enabled: false }
  }
  for (const id of enabledRules) {
    rules[id] = { enabled: true }
  }
  if (runOptionRules) {
    Object.assign(rules, runOptionRules)
  }
  return rules
}

function formatViolation(violation: Result): string {
  const nodes = violation.nodes
    .map(node => {
      const target = node.target.map(segment => (Array.isArray(segment) ? segment.join(' >> ') : segment)).join(', ')
      const summary = node.failureSummary ? ` — ${node.failureSummary.replaceAll(/\s+/g, ' ').trim()}` : ''
      return `    - ${target}${summary}`
    })
    .join('\n')
  return `[${violation.impact ?? 'unknown'}] ${violation.id}: ${violation.help} (${violation.helpUrl})\n${nodes}`
}

export interface WebComponentQueryRoot {
  querySelectorAll(selectors: string): Iterable<object>
  readonly shadowRoot?: WebComponentQueryRoot | null
}

interface UpdatableElement {
  readonly updateComplete: Promise<unknown>
}

interface ShadowHostElement {
  readonly shadowRoot: WebComponentQueryRoot
}

function hasUpdateComplete(node: object): node is UpdatableElement {
  return 'updateComplete' in node && node.updateComplete instanceof Promise
}

function hasShadowRoot(node: object): node is ShadowHostElement {
  return (
    'shadowRoot' in node &&
    typeof node.shadowRoot === 'object' &&
    node.shadowRoot !== null &&
    'querySelectorAll' in node.shadowRoot &&
    typeof node.shadowRoot.querySelectorAll === 'function'
  )
}

const MAX_FLUSH_PASSES = 10

function collectPendingUpdates(
  root: WebComponentQueryRoot,
  seenPromises: WeakSet<Promise<unknown>>,
  pending: Promise<unknown>[]
): void {
  const visitedRoots = new Set<WebComponentQueryRoot>()
  const queue: WebComponentQueryRoot[] = [root]

  while (queue.length > 0) {
    const current = queue.shift()!
    if (visitedRoots.has(current)) continue
    visitedRoots.add(current)

    if (hasUpdateComplete(current) && !seenPromises.has(current.updateComplete)) {
      seenPromises.add(current.updateComplete)
      pending.push(current.updateComplete)
    }
    if (hasShadowRoot(current) && !visitedRoots.has(current.shadowRoot)) {
      queue.push(current.shadowRoot)
    }

    for (const node of current.querySelectorAll('*')) {
      if (hasUpdateComplete(node) && !seenPromises.has(node.updateComplete)) {
        seenPromises.add(node.updateComplete)
        pending.push(node.updateComplete)
      }
      if (hasShadowRoot(node) && !visitedRoots.has(node.shadowRoot)) {
        queue.push(node.shadowRoot)
      }
    }
  }
}

/**
 * 递归等待指定容器及其开放 Shadow DOM 下所有 Lit / Web Component 后代完成异步渲染，
 * 避免在嵌套 Shadow DOM 尚未就绪时执行扫描。
 */
export async function flushWebComponents(root: WebComponentQueryRoot): Promise<void> {
  const seenPromises = new WeakSet<Promise<unknown>>()
  for (let pass = 0; pass < MAX_FLUSH_PASSES; pass += 1) {
    const pending: Promise<unknown>[] = []
    collectPendingUpdates(root, seenPromises, pending)
    if (pending.length === 0) return
    await Promise.all(pending)
  }
}

export async function assertNoA11yViolations(root: ElementContext, options: A11yAuditOptions = {}): Promise<void> {
  const profile = options.profile ?? 'component'
  const rules = buildRulesMap(
    profile,
    options.disabledRules ?? [],
    options.enabledRules ?? [],
    options.runOptions?.rules
  )
  const results = await axe.run(root, {
    ...options.runOptions,
    rules
  })
  if (results.violations.length === 0) return
  const details = results.violations.map(formatViolation).join('\n\n')
  throw new Error(
    `Expected 0 axe-core violations (profile="${profile}"), found ${results.violations.length}:\n\n${details}`
  )
}
