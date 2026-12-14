import fs from 'node:fs'
import path from 'node:path'

/**
 * `@vue/runtime-dom` 的 `shouldSetAsProp` 硬编码返回 `false` 的原生重名属性。
 * 这些属性即使作为单字词出现在 Lit 组件原型上，Vue `:attr="false"` 仍会走
 * `patchAttr` 写入 `attr="false"`，被 Lit 解析为 `true`。
 */
export const VUE_SHOULD_SET_AS_PROP_FALSE = new Set([
  'spellcheck',
  'draggable',
  'translate',
  'autocorrect',
  'form',
  'list',
  'type',
  'width',
  'height'
])

function toKebabCase(name) {
  return name.replace(/[A-Z]/g, ch => `-${ch.toLowerCase()}`)
}

function toCamelCase(name) {
  return name.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
}

/**
 * 从 `packages/web-ui/src/components` 收集所有 `<web-ui-*>` 组件声明的高危布尔 attribute：
 * 1. 多词 kebab-case（含 `-`），Vue `patchAttr` 不会移除 `false`；
 * 2. 与 `VUE_SHOULD_SET_AS_PROP_FALSE` 重名的单词布尔属性（如 `draggable`）。
 *
 * @param {string} root
 * @returns {Set<string>}
 */
export function collectHazardousWebUiBoolAttrs(root) {
  const componentsDir = path.join(root, 'packages/web-ui/src/components')
  const attrs = new Set()
  if (!fs.existsSync(componentsDir)) return attrs

  const propertyRe = /@property\(\{[^}]*\btype:\s*Boolean\b([^}]*)\}\)\s*(?:override\s+)?(?:get\s+)?([a-zA-Z0-9_]+)/g

  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === '__tests__') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue
      const source = fs.readFileSync(full, 'utf8')
      for (const match of source.matchAll(propertyRe)) {
        const optionsText = match[1] ?? ''
        const propName = match[2]
        const attrMatch = optionsText.match(/\battribute:\s*['"]([a-z0-9-]+)['"]/)
        const attrName = attrMatch ? attrMatch[1] : toKebabCase(propName)
        if (attrName.includes('-') || VUE_SHOULD_SET_AS_PROP_FALSE.has(attrName)) {
          attrs.add(attrName)
        }
      }
    }
  }

  walk(componentsDir)
  return attrs
}

function exprHandlesUndefinedOrConstantTrue(expr) {
  const trimmed = expr.trim()
  if (trimmed === 'true') return true
  if (/\|\|\s*undefined\b/.test(trimmed)) return true
  if (/\?\s*undefined\s*:/.test(trimmed) || /:\s*undefined\b/.test(trimmed)) return true
  return false
}

/**
 * 扫描 Vue 模板文本中的 `<web-ui-*>` 动态绑定，返回违规列表。
 *
 * @param {string} template
 * @param {Set<string>} hazardousAttrs
 * @param {number} [lineOffset]
 * @returns {Array<{ line: number, attr: string, suggestion: string }>}
 */
export function findUnsafeVueWebUiBoolBindings(template, hazardousAttrs, lineOffset = 0) {
  const violations = []
  const tagStartRe = /<web-ui-[a-z-]+(?=[\s>])/g

  for (const startMatch of template.matchAll(tagStartRe)) {
    const startIdx = startMatch.index
    let i = startIdx + startMatch[0].length
    let quote = null
    while (i < template.length) {
      const ch = template[i]
      if (quote) {
        if (ch === quote && template[i - 1] !== '\\') quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        break
      }
      i += 1
    }
    const tagText = template.slice(startIdx, i + 1)
    const baseLine = template.slice(0, startIdx).split('\n').length + lineOffset

    const bindingRe = /(^|\s):([a-z][a-z0-9-]*)(?!\.prop\b)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    for (const bindMatch of tagText.matchAll(bindingRe)) {
      const attr = bindMatch[2]
      if (!hazardousAttrs.has(attr)) continue
      const expr = bindMatch[3] ?? bindMatch[4] ?? ''
      if (exprHandlesUndefinedOrConstantTrue(expr)) continue
      const relativeLine = tagText.slice(0, bindMatch.index).split('\n').length - 1
      violations.push({
        line: baseLine + relativeLine,
        attr,
        suggestion: `.${toCamelCase(attr)}="${expr}" or :${attr}="${expr} || undefined"`
      })
    }
  }

  return violations
}

function collectFiles(dir, predicate, results) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name.startsWith('.') ||
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === 'generated'
    ) {
      continue
    }
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) collectFiles(full, predicate, results)
    else if (entry.isFile() && predicate(full)) results.push(full)
  }
}

function scanRepo(root) {
  const hazardousAttrs = collectHazardousWebUiBoolAttrs(root)
  const errors = []

  const vueFiles = []
  const appsDir = path.join(root, 'apps')
  if (fs.existsSync(appsDir)) {
    collectFiles(appsDir, file => file.endsWith('.vue'), vueFiles)
  }

  for (const file of vueFiles) {
    const content = fs.readFileSync(file, 'utf8')
    const rel = path.relative(root, file)
    for (const v of findUnsafeVueWebUiBoolBindings(content, hazardousAttrs)) {
      errors.push(`${rel}:${v.line}: unsafe Vue binding :${v.attr} on <web-ui-*>; use ${v.suggestion}`)
    }
  }

  const docsDir = path.join(root, 'packages/web-ui/docs')
  const mdFiles = []
  collectFiles(docsDir, file => file.endsWith('.md'), mdFiles)
  const vueFenceRe = /```vue[^\n]*\n([\s\S]*?)```/g
  for (const file of mdFiles) {
    const content = fs.readFileSync(file, 'utf8')
    const rel = path.relative(root, file)
    for (const fenceMatch of content.matchAll(vueFenceRe)) {
      const lineOffset = content.slice(0, fenceMatch.index).split('\n').length
      for (const v of findUnsafeVueWebUiBoolBindings(fenceMatch[1], hazardousAttrs, lineOffset)) {
        errors.push(`${rel}:${v.line}: unsafe Vue binding :${v.attr} on <web-ui-*>; use ${v.suggestion}`)
      }
    }
  }

  return errors
}

export const vueWebComponentBoolProps = {
  make(ctx) {
    const prevRun = typeof ctx.run === 'function' ? ctx.run : null
    return {
      ...ctx,
      async run() {
        if (prevRun) {
          const prev = await prevRun()
          if (!prev.ok) return prev
        }
        const errors = scanRepo(ctx.root)
        return errors.length > 0 ? { ok: false, error: errors.join('\n') } : { ok: true, value: undefined }
      }
    }
  }
}
