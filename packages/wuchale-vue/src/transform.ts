// cspell:words txts
import {
  NodeTypes,
  type ElementNode,
  type InterpolationNode,
  type SourceLocation,
  type TemplateChildNode
} from '@vue/compiler-dom'
import { babelParse, MagicString, parse } from '@vue/compiler-sfc'
import { getKey, type HeuristicFunc, type Scope, type Text, type TransformCtx, type TransformOutput } from 'wuchale'

import { richMessage, richRuntime, type InterpolationInfo } from './rich'
import { collectScriptEdits, type ScriptEdit } from './script'

import type { VueDiagnostic } from './index'

const deniedAttributes = new Set([
  // 结构与身份
  'class',
  'id',
  'style',
  'key',
  'ref',
  'slot',
  'is',
  'to',
  'name',
  'property',
  // 表单与资源
  'type',
  'value',
  'for',
  'form',
  'list',
  'dirname',
  'action',
  'formaction',
  'method',
  'enctype',
  'target',
  'rel',
  'download',
  'href',
  'src',
  'srcset',
  'sizes',
  'poster',
  'cite',
  'hreflang',
  'media',
  'as',
  'integrity',
  'crossorigin',
  'referrerpolicy',
  'ping',
  // 媒体与布局机器值
  'width',
  'height',
  'loading',
  'decoding',
  'fetchpriority',
  'preload',
  'autoplay',
  'controls',
  'loop',
  'muted',
  'playsinline',
  'frameborder',
  'scrolling',
  'sandbox',
  'allow',
  'allowfullscreen',
  // 表单状态与校验
  'autocomplete',
  'autocapitalize',
  'inputmode',
  'enterkeyhint',
  'pattern',
  'min',
  'max',
  'step',
  'minlength',
  'maxlength',
  'rows',
  'cols',
  'wrap',
  'size',
  'multiple',
  'accept',
  'capture',
  'checked',
  'selected',
  'disabled',
  'readonly',
  'required',
  'autofocus',
  'novalidate',
  'formnovalidate',
  // 可访问性机器值
  'role',
  'tabindex',
  'aria-hidden',
  'aria-controls',
  'aria-labelledby',
  'aria-describedby',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
  'aria-owns',
  'aria-activedescendant',
  // 全局机器值
  'open',
  'hidden',
  'draggable',
  'contenteditable',
  'spellcheck',
  'translate',
  'dir',
  'lang',
  'accesskey',
  'nonce',
  'part',
  'exportparts',
  'popover',
  'popovertarget',
  'popovertargetaction'
])
const ignoredElements = new Set(['script', 'style', 'code', 'pre', 'textarea'])
const rawContentDirectives = new Set(['html', 'text'])

// 显式登记优先于 denylist，让消费者能放开组件上同名的数据属性。
function isTranslatableAttribute(name: string, tag: string, componentAttributes: Record<string, string[]>) {
  const lower = name.toLowerCase()
  if (componentAttributes[tag]?.some(attribute => attribute.toLowerCase() === lower)) return true
  return !deniedAttributes.has(lower) && !lower.startsWith('data-') && !lower.startsWith('v-')
}

// 仅剥离指向父容器具名插槽的节点（<template v-slot/#name> 或静态 slot="..." 属性），
// 不剥离普通组件自身携带的 v-slot（如 <ChildComp v-slot="{ x }">）。
function isSlotChild(child: TemplateChildNode): boolean {
  if (child.type !== NodeTypes.ELEMENT) return false
  if (child.tag === 'template') {
    return child.props.some(prop => prop.type === NodeTypes.DIRECTIVE && prop.name === 'slot')
  }
  return child.props.some(prop => prop.type === NodeTypes.ATTRIBUTE && prop.name === 'slot')
}

type Edit = ScriptEdit

function textParts(content: string) {
  const body = content.trim()
  const start = content.indexOf(body)
  return { body, leading: content.slice(0, start), trailing: content.slice(start + body.length) }
}

function hasReservedIdentifier(value: unknown): boolean {
  if (value == null || typeof value !== 'object') return false
  if ('type' in value && value.type === 'Identifier' && 'name' in value && typeof value.name === 'string') {
    return value.name.startsWith('_w_')
  }
  return Object.values(value).some(hasReservedIdentifier)
}

function containsName(value: unknown, name: string): boolean {
  if (typeof value === 'string') return value.includes(name)
  if (value == null || typeof value !== 'object') return false
  return Object.values(value).some(child => containsName(child, name))
}

// Vue 的 parser 会从 props 中移除 v-pre；只扫描 AST 定位的 opening tag，并跳过属性值。
function hasVPre(node: ElementNode, source: string): boolean {
  let i = node.loc.start.offset + node.tag.length + 1
  while (i < node.loc.end.offset) {
    while (/\s/.test(source[i])) i++
    if (source[i] === '>' || source[i] === '/') return false
    const start = i
    while (i < node.loc.end.offset && !/[\s=/>]/.test(source[i])) i++
    const name = source.slice(start, i)
    if (name === 'v-pre' || name.startsWith('v-pre.') || name.startsWith('v-pre:')) return true
    while (/\s/.test(source[i])) i++
    if (source[i] !== '=') continue
    i++
    while (/\s/.test(source[i])) i++
    const quote = source[i]
    if (quote === '"' || quote === "'") {
      i++
      while (i < node.loc.end.offset && source[i] !== quote) i++
      i++
    } else {
      while (i < node.loc.end.offset && !/[\s>]/.test(source[i])) i++
    }
  }
  return false
}

export function transformVue(
  ctx: TransformCtx,
  heuristic: HeuristicFunc,
  onWarn: (diagnostic: VueDiagnostic) => void,
  componentAttributes: Record<string, string[]>
): TransformOutput {
  const { content, filename, index } = ctx
  const unchanged = (): TransformOutput => ({ txts: [], output: () => ({}) })
  const report = (code: VueDiagnostic['code'], message: string, loc?: SourceLocation) => {
    onWarn({
      code,
      message,
      filename,
      offset: loc?.start.offset ?? 0,
      line: loc?.start.line ?? 1,
      column: loc?.start.column ?? 1
    })
  }
  if (!filename.endsWith('.vue') || filename.includes('?')) return unchanged()
  const { descriptor, errors } = parse(content, { filename })
  if (errors.length) {
    for (const error of errors) {
      report(
        'parse-error',
        typeof error === 'string' ? error : error.message,
        typeof error !== 'string' && 'loc' in error ? error.loc : undefined
      )
    }
    return unchanged()
  }
  const { template, script, scriptSetup } = descriptor
  if (!template) return unchanged()
  if (
    script ||
    template.src ||
    (template.lang && template.lang !== 'html') ||
    scriptSetup?.src ||
    (scriptSetup?.lang && !['js', 'ts'].includes(scriptSetup.lang))
  ) {
    report('unsupported-sfc', '当前仅支持 inline HTML template 与 JS/TS script setup；保留整个 SFC。', template.loc)
    return unchanged()
  }
  const templatePluralNames = new Set<string>()
  if (scriptSetup) {
    try {
      const scriptAst = babelParse(scriptSetup.content, {
        sourceType: 'module',
        plugins: scriptSetup.lang === 'ts' ? ['typescript'] : []
      })
      for (const statement of scriptAst.program.body) {
        if (statement.type !== 'ImportDeclaration' || !/(?:^|\/)plural\.js$/.test(statement.source.value)) continue
        for (const specifier of statement.specifiers) {
          if (specifier.type === 'ImportDefaultSpecifier') templatePluralNames.add(specifier.local.name)
        }
      }
      if (hasReservedIdentifier(scriptAst)) {
        report('binding-collision', 'script 使用了 wuchale 保留的 _w_ identifier；保留整个 SFC。', scriptSetup.loc)
        return unchanged()
      }
    } catch (error) {
      report('parse-error', error instanceof Error ? error.message : String(error), scriptSetup.loc)
      return unchanged()
    }
  }
  if (!template.ast) {
    report('unsupported-sfc', 'template AST 不可用；保留整个 SFC。', template.loc)
    return unchanged()
  }
  // 模板 entity 和 JavaScript escape 会改变绑定名称，必须同时检查解码后的 AST。
  const uniqueName = (base: string) => {
    while (content.includes(base) || containsName(template.ast, base)) base += '_'
    return base
  }
  const runtime = uniqueName('_w_runtime_')
  const display = uniqueName('_w_display_')
  let usesDisplay = false
  let usesPlural = false
  let usesRich = false
  const rich = uniqueName('W_w_rich_')
  const richContent = uniqueName('W_w_content_')
  const richChildren = uniqueName('_w_children_')
  const composite = uniqueName('_w_message_')
  const clone = uniqueName('_w_clone_')
  const plural = uniqueName('_w_plural_')
  const locale = uniqueName('_w_locale_')
  const txts: Text[] = []
  const edits: Edit[] = []

  const literalAllowed = (body: string, loc: SourceLocation): boolean => {
    // wuchale 将这些字面量编译为占位符，而静态消息没有对应的 args。
    if (/\{\d+\}|<\/?\d+\/?>/u.test(body)) {
      report('unsupported-template', '静态文案包含 wuchale 保留的占位符语法；保留原文。', loc)
      return false
    }
    return true
  }
  const message = (
    body: string | string[],
    path: Scope[],
    loc: SourceLocation,
    placeholders: Text['placeholders'] = [],
    structured = false
  ): number | null => {
    if (
      !body.length ||
      (!structured &&
        !placeholders.length &&
        !(Array.isArray(body) ? body : [body]).every(part => literalAllowed(part, loc)))
    )
      return null
    const text: Text = { body, path, placeholders, type: 'message' }
    if (heuristic(text, filename) !== 'message') return null
    if (!index.has(getKey(body))) return null
    txts.push(text)
    return index.get(getKey(body))
  }

  const location = (start: number, end: number): SourceLocation => {
    const position = (offset: number) => {
      const lines = content.slice(0, offset).split('\n')
      return { offset, line: lines.length, column: lines[lines.length - 1].length + 1 }
    }
    return { start: position(start), end: position(end), source: content.slice(start, end) }
  }
  const collect = (source: string, offset: number, expression: boolean, parents: Scope[]): Edit[] => {
    try {
      return collectScriptEdits(
        source,
        scriptSetup?.lang === 'ts',
        expression,
        (body, start, end, scopes, placeholders, args = [], pluralCall) => {
          const loc = location(offset + start, offset + end)
          const id = message(body, [...parents, ...scopes], loc, placeholders ?? args.map((arg, i) => [String(i), arg]))
          if (id == null) return null
          if (pluralCall) usesPlural = true
          return pluralCall
            ? `${pluralCall.callee}(${pluralCall.count}, ${plural}(${id}), ${locale}())`
            : `${runtime}(${id}${args.length ? `, [${args.join(', ')}]` : ''})`
        },
        (start, end) =>
          report(
            'unsupported-template',
            '无法静态解析的复数或 tagged template；整体保留原文。',
            location(offset + start, offset + end)
          ),
        expression ? templatePluralNames : []
      )
    } catch (error) {
      report(
        'parse-error',
        error instanceof Error ? error.message : String(error),
        location(offset, offset + source.length)
      )
      return []
    }
  }
  const strings = (source: string, offset: number, expression: boolean, parents: Scope[], destination = edits) => {
    for (const edit of collect(source, offset, expression, parents)) {
      destination.push({ start: offset + edit.start, end: offset + edit.end, replacement: edit.replacement })
    }
  }
  const rewriteExpression = (source: string, offset: number, parents: Scope[]): string => {
    const localEdits = collect(source, offset, true, parents)
    if (!localEdits.length) return source
    const ms = new MagicString(source)
    for (const edit of localEdits) ms.overwrite(edit.start, edit.end, edit.replacement)
    return ms.toString()
  }
  const visitInterpolation = (item: InterpolationInfo, path: Scope[], destination = edits) => {
    if (item.raw === item.source) strings(item.raw, item.start, true, path, destination)
    else report('unsupported-template', '编码的插值表达式保留原文。', item.loc)
  }
  if (scriptSetup) strings(scriptSetup.content, scriptSetup.loc.start.offset, false, [])

  const properties = (node: ElementNode, path: Scope[], destination = edits) => {
    for (const prop of node.props) {
      if (
        prop.type === NodeTypes.DIRECTIVE &&
        prop.name === 'bind' &&
        prop.arg?.type === NodeTypes.SIMPLE_EXPRESSION &&
        prop.arg.isStatic &&
        isTranslatableAttribute(prop.arg.content, node.tag, componentAttributes) &&
        prop.exp?.type === NodeTypes.SIMPLE_EXPRESSION
      ) {
        if (prop.exp.content === prop.exp.loc.source)
          strings(
            prop.exp.content,
            prop.exp.loc.start.offset,
            true,
            [...path, { type: 'attribute', name: prop.arg.content }],
            destination
          )
        else report('unsupported-template', '编码的绑定表达式保留原文。', prop.loc)
      }
      if (
        prop.type !== NodeTypes.ATTRIBUTE ||
        !isTranslatableAttribute(prop.name, node.tag, componentAttributes) ||
        !prop.value
      )
        continue
      const bound = node.props.some(
        sibling =>
          sibling.type === NodeTypes.DIRECTIVE &&
          sibling.name === 'bind' &&
          sibling.arg?.type === NodeTypes.SIMPLE_EXPRESSION &&
          sibling.arg.isStatic &&
          sibling.arg.content === prop.name
      )
      if (bound) {
        report('unsupported-template', '静态属性与同名 v-bind 共存；保留该属性。', prop.loc)
        continue
      }
      const { body, leading, trailing } = textParts(prop.value.content)
      const id = message(body, [...path, { type: 'attribute', name: prop.name }], prop.loc)
      if (id == null) continue
      const expression = [leading && JSON.stringify(leading), `${runtime}(${id})`, trailing && JSON.stringify(trailing)]
        .filter(Boolean)
        .join(' + ')
        .replaceAll('"', '&quot;')
      destination.push({
        start: prop.loc.start.offset,
        end: prop.loc.end.offset,
        replacement: `:${prop.name}="${expression}"`
      })
    }
  }

  const extendPath = (base: Scope[], tags: string[]): Scope[] => [
    ...base,
    ...tags.map(name => ({ type: 'element' as const, name }))
  ]
  const visitInterpolationNode = (child: InterpolationNode, path: Scope[]) => {
    if (child.content.type === NodeTypes.SIMPLE_EXPRESSION) {
      visitInterpolation(
        {
          raw: child.content.content,
          source: child.content.loc.source,
          start: child.content.loc.start.offset,
          loc: child.loc
        },
        path
      )
    } else {
      report('unsupported-template', '不支持的插值表达式；保留原文。', child.loc)
    }
  }
  const visitFlowChildren = (nodes: TemplateChildNode[], path: Scope[]) => {
    for (const child of nodes) {
      if (child.type === NodeTypes.INTERPOLATION) visitInterpolationNode(child, path)
      else if (child.type === NodeTypes.ELEMENT) visit(child, path)
    }
  }

  const isTranslatableText = (raw: string, path: Scope[]): boolean => {
    const { body } = textParts(raw)
    if (!body) return false
    return heuristic({ body, path, placeholders: [], type: 'message' }, filename) === 'message'
  }
  const containsTranslatableContent = (node: TemplateChildNode, parents: Scope[]): boolean => {
    if (node.type === NodeTypes.TEXT) return isTranslatableText(node.content, parents)
    if (node.type !== NodeTypes.ELEMENT) return false
    const path: Scope[] = [...parents, { type: 'element', name: node.tag }]
    for (const prop of node.props) {
      if (
        prop.type === NodeTypes.ATTRIBUTE &&
        isTranslatableAttribute(prop.name, node.tag, componentAttributes) &&
        prop.value &&
        isTranslatableText(prop.value.content, [...path, { type: 'attribute', name: prop.name }])
      ) {
        return true
      }
      if (
        prop.type === NodeTypes.DIRECTIVE &&
        rawContentDirectives.has(prop.name) &&
        prop.exp?.type === NodeTypes.SIMPLE_EXPRESSION
      ) {
        const rawExp = prop.exp.content.trim()
        const quoted = rawExp.match(/^(['"`])([\s\S]*)\1$/)
        if (quoted && isTranslatableText(quoted[2], path)) return true
      }
    }
    return node.children.some(child => containsTranslatableContent(child, path))
  }

  const visit = (node: TemplateChildNode, parents: Scope[]) => {
    if (node.type !== NodeTypes.ELEMENT) return
    if (
      hasVPre(node, content) ||
      ignoredElements.has(node.tag) ||
      node.props.some(prop => prop.type === NodeTypes.DIRECTIVE && rawContentDirectives.has(prop.name))
    ) {
      if (containsTranslatableContent(node, parents)) {
        report('unsupported-template', '跳过 v-pre、原始内容或保留空白的元素。', node.loc)
      }
      return
    }
    if (node.ns !== 0) {
      if (containsTranslatableContent(node, parents)) {
        report('unsupported-template', '非 HTML 元素暂不转换。', node.loc)
      }
      return
    }
    const path: Scope[] = [...parents, { type: 'element', name: node.tag }]
    const slotChildren: TemplateChildNode[] = []
    const flowChildren: TemplateChildNode[] = []
    for (const child of node.children) {
      if (isSlotChild(child)) slotChildren.push(child)
      else flowChildren.push(child)
    }
    const meaningfulFlow = flowChildren.filter(
      child => child.type !== NodeTypes.COMMENT && (child.type !== NodeTypes.TEXT || child.content.trim())
    )
    if (!meaningfulFlow.length) {
      properties(node, path)
      for (const slot of slotChildren) visit(slot, path)
      return
    }
    const firstIdx = flowChildren.indexOf(meaningfulFlow[0])
    const lastIdx = flowChildren.lastIndexOf(meaningfulFlow[meaningfulFlow.length - 1])
    const compactFlow = flowChildren.slice(firstIdx, lastIdx + 1)
    const flowStart = compactFlow[0].loc.start.offset
    const flowEnd = compactFlow[compactFlow.length - 1].loc.end.offset
    const flowContiguous = !slotChildren.some(
      slot => slot.loc.start.offset < flowEnd && slot.loc.end.offset > flowStart
    )

    const hasInterpolation = meaningfulFlow.some(child => child.type === NodeTypes.INTERPOLATION)
    const hasText = meaningfulFlow.some(child => child.type === NodeTypes.TEXT)
    const textOnly = meaningfulFlow.every(
      child => child.type === NodeTypes.TEXT || child.type === NodeTypes.INTERPOLATION
    )
    const decorationOnly = meaningfulFlow.every(
      child => child.type === NodeTypes.TEXT || (child.type === NodeTypes.ELEMENT && child.children.length === 0)
    )
    const hasNonEmptyElement = meaningfulFlow.some(
      child => child.type === NodeTypes.ELEMENT && child.children.length > 0
    )
    const mixed = (hasText && !textOnly && !decorationOnly) || (!hasText && hasInterpolation && hasNonEmptyElement)

    // 分支 A：具名插槽交错夹在默认流内部，无法安全单区间覆写。
    if (!flowContiguous && (mixed || hasText)) {
      properties(node, path)
      report('unsupported-template', '具名插槽与默认流内容交错；保留默认流原文。', node.loc)
      for (const slot of slotChildren) visit(slot, path)
      if (!hasText) visitFlowChildren(compactFlow, path)
      return
    }

    // 分支 B：富文本候选。
    if (mixed) {
      for (const slot of slotChildren) visit(slot, path)
      const sentence = richMessage(node, compactFlow, content, richContent, richChildren, child =>
        hasVPre(child, content)
      )
      if (!sentence) {
        properties(node, path)
        if (!compactFlow.some(child => child.type === NodeTypes.TEXT && isTranslatableText(child.content, path))) {
          visitFlowChildren(compactFlow, path)
          return
        }
        report('unsupported-template', '富文本包含不支持的结构、指令或保留内容；保留默认流原文。', node.loc)
        return
      }
      const parts = textParts(sentence.body)
      const id = message(parts.body, path, node.loc, sentence.placeholders, true)
      if (id == null) {
        properties(node, path)
        if (!hasText) {
          visitFlowChildren(compactFlow, path)
          return
        }
        for (const arg of sentence.args) {
          visitInterpolation(arg, extendPath(path, arg.path))
        }
        for (const slot of sentence.slots) {
          properties(slot.node, extendPath(path, slot.path))
        }
        return
      }
      usesRich = true
      usesDisplay ||= sentence.args.length > 0
      const attribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
      const compiledArgs = sentence.args.map(arg => {
        const argPath = extendPath(path, arg.path)
        const expr = arg.raw === arg.source ? rewriteExpression(arg.raw, arg.start, argPath) : arg.raw
        return `${display}((${expr}))`
      })
      const args = attribute(`[${compiledArgs.join(', ')}]`)
      const fallback = attribute(JSON.stringify(sentence.fallback))
      properties(node, path)
      const slots = sentence.slots
        .map(slot => {
          const local: Edit[] = []
          properties(slot.node, extendPath(path, slot.path), local)
          const original = new MagicString(slot.original)
          for (const edit of local)
            original.overwrite(
              edit.start - slot.node.loc.start.offset,
              edit.end - slot.node.loc.start.offset,
              edit.replacement
            )
          return `<template #w${slot.id}="{ children: ${richChildren} }">${original.toString()}</template>`
        })
        .join('')
      edits.push({
        start: flowStart,
        end: flowEnd,
        replacement: `${parts.leading}<${rich} :message="${composite}(${id})" :args="${args}" :parents="${JSON.stringify(sentence.parents)}" :fallback="${fallback}">${slots}</${rich}>${parts.trailing}`
      })
      return
    }

    // 分支 C：非富文本。
    properties(node, path)
    for (const slot of slotChildren) visit(slot, path)
    if (hasInterpolation) {
      if (!hasText) {
        visitFlowChildren(compactFlow, path)
        return
      }
      // 两阶段提交：先校验收集并判定外层消息，避免早退留下孤儿 txts。
      const placeholders: Text['placeholders'] = []
      const items: InterpolationInfo[] = []
      let body = ''
      for (const child of compactFlow) {
        if (child.type === NodeTypes.COMMENT) continue
        if (child.type === NodeTypes.TEXT) {
          if (!literalAllowed(child.content, child.loc)) return
          body += child.content
        } else if (child.type === NodeTypes.INTERPOLATION && child.content.type === NodeTypes.SIMPLE_EXPRESSION) {
          const i = items.length
          items.push({
            raw: child.content.content,
            source: child.content.loc.source,
            start: child.content.loc.start.offset,
            loc: child.loc
          })
          placeholders.push([String(i), child.content.content])
          body += `{${i}}`
        } else {
          report('unsupported-template', '不支持的插值表达式；保留整句。', child.loc)
          return
        }
      }
      const parts = textParts(body)
      const id = message(parts.body, path, node.loc, placeholders)
      if (id == null) {
        for (const item of items) visitInterpolation(item, path)
        return
      }
      usesDisplay = true
      const args = items.map(item => {
        const expr = item.raw === item.source ? rewriteExpression(item.raw, item.start, path) : item.source
        return `${display}((${expr}))`
      })
      edits.push({
        start: flowStart,
        end: flowEnd,
        replacement: `${parts.leading}{{ ${runtime}(${id}, [${args.join(', ')}]) }}${parts.trailing}`
      })
      return
    }
    for (const child of compactFlow) {
      if (child.type === NodeTypes.COMMENT) continue
      if (child.type === NodeTypes.TEXT && child.content.trim()) {
        const { body, leading, trailing } = textParts(child.content)
        const id = message(body, path, child.loc)
        if (id == null) continue
        edits.push({
          start: child.loc.start.offset,
          end: child.loc.end.offset,
          replacement: `${leading}{{ ${runtime}(${id}) }}${trailing}`
        })
      } else {
        visit(child, path)
      }
    }
  }
  for (const child of template.ast.children) {
    if (child.type === NodeTypes.TEXT && child.content.trim()) {
      report('unsupported-template', 'template 顶层文本暂不转换。', child.loc)
    } else if (child.type === NodeTypes.INTERPOLATION) {
      visitInterpolationNode(child, [])
    } else visit(child, [])
  }
  if (!txts.length) return unchanged()
  return {
    txts,
    output(header) {
      const source = new MagicString(content)
      for (const edit of edits) source.overwrite(edit.start, edit.end, edit.replacement)
      const imports = [usesDisplay && `toDisplayString as ${display}`, usesRich && `cloneVNode as ${clone}`].filter(
        Boolean
      )
      const displayImport = imports.length ? `import { ${imports.join(', ')} } from 'vue'\n` : ''
      const params = scriptSetup?.lang === 'ts' ? 'id: number, args?: string[]' : 'id, args'
      // 每次 render 才读取 getter，保持 Vue tracking，并兼容核心的 HMR Runtime 包装器。
      const pluralInit = usesPlural
        ? `const ${plural} = (id${scriptSetup?.lang === 'ts' ? ': number' : ''}) => ${ctx.expr.reactive}.p(id)\nconst ${locale} = () => ${ctx.expr.reactive}.l\n`
        : ''
      const richInit = usesRich
        ? `const ${composite} = id => ${ctx.expr.reactive}.c(id)\n${richRuntime(rich, richContent, clone)}`
        : ''
      const init = `${header}\n${displayImport}const ${runtime} = (${params}) => ${ctx.expr.reactive}(id, args)\n${pluralInit}${richInit}`
      if (scriptSetup) source.appendLeft(scriptSetup.loc.start.offset, `\n${init}`)
      else source.prepend(`<script setup>\n${init}</script>\n`)
      return {
        code: source.toString(),
        map: source.generateMap({ source: filename, includeContent: true, hires: true })
      }
    }
  }
}
