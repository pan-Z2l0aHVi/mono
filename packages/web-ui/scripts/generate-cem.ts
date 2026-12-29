import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

export interface CemType {
  text: string
}

export interface CemField {
  kind: 'field'
  name: string
  type?: CemType
  default?: string
  attribute?: string
  reflects?: boolean
  description?: string
}

export interface CemAttribute {
  name: string
  fieldName: string
  type?: CemType
  default?: string
  description?: string
}

export interface CemEvent {
  name: string
  type: CemType
}

export interface CemNamedItem {
  name: string
}

export interface CemClassDeclaration {
  kind: 'class'
  name: string
  tagName: string
  customElement: true
  description?: string
  superclass: { name: string; package: string }
  members?: CemField[]
  attributes?: CemAttribute[]
  events?: CemEvent[]
  slots?: CemNamedItem[]
  cssParts?: CemNamedItem[]
  cssProperties?: CemNamedItem[]
}

export interface CemExport {
  kind: 'js' | 'custom-element-definition'
  name: string
  declaration: { name: string; module: string }
}

export interface CemModule {
  kind: 'javascript-module'
  path: string
  declarations: CemClassDeclaration[]
  exports: CemExport[]
}

export interface CustomElementsManifest {
  schemaVersion: '1.0.0'
  readme: string
  modules: CemModule[]
}

const OVERLAY_DELAY_PROPS = [
  {
    name: 'showDelay',
    attribute: 'show-delay',
    type: 'number',
    default: '200',
    description: 'Delay in milliseconds before showing the overlay.'
  },
  {
    name: 'hideDelay',
    attribute: 'hide-delay',
    type: 'number',
    default: '100',
    description: 'Delay in milliseconds before hiding the overlay.'
  }
] as const

const compareStrings = (a: string, b: string): number => a.localeCompare(b)

function walkTsFiles(directory: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '__tests__') continue
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      results.push(fullPath)
    }
  }
  return results.sort(compareStrings)
}

function getDecorators(node: ts.Node): readonly ts.Decorator[] {
  return ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []
}

function getCallDecorator(node: ts.Node, name: string): ts.CallExpression | null {
  for (const decorator of getDecorators(node)) {
    if (
      ts.isCallExpression(decorator.expression) &&
      ts.isIdentifier(decorator.expression.expression) &&
      decorator.expression.expression.text === name
    ) {
      return decorator.expression
    }
  }
  return null
}

function isExported(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : []
  return modifiers.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)
}

function isPrivateOrProtected(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : []
  return modifiers.some(
    modifier => modifier.kind === ts.SyntaxKind.PrivateKeyword || modifier.kind === ts.SyntaxKind.ProtectedKeyword
  )
}

function extractJsDocDescription(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  const comments = ts.getLeadingCommentRanges(sourceFile.text, node.pos) ?? []
  for (let index = comments.length - 1; index >= 0; index -= 1) {
    const range = comments[index]
    const raw = sourceFile.text.slice(range.pos, range.end)
    if (!raw.startsWith('/**')) continue
    const cleaned = raw
      .replace(/^\/\*\*/, '')
      .replace(/\*\/$/, '')
      .split('\n')
      .map(line => line.replace(/^\s*\*\s?/, '').trim())
      .filter(line => line.length > 0 && !line.startsWith('@'))
      .join(' ')
      .trim()
    if (cleaned.length > 0) return cleaned
  }
  return undefined
}

function parsePropertyDecoratorOptions(
  callExpr: ts.CallExpression,
  fieldName: string
): { attribute: string | null; reflects: boolean; litType: string | undefined } {
  let attribute: string | null = fieldName.toLowerCase()
  let reflects = false
  let litType: string | undefined

  const firstArg = callExpr.arguments[0]
  if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
    for (const prop of firstArg.properties) {
      if (!ts.isPropertyAssignment(prop)) continue
      const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null
      if (key === 'attribute') {
        if (prop.initializer.kind === ts.SyntaxKind.FalseKeyword) {
          attribute = null
        } else if (ts.isStringLiteral(prop.initializer)) {
          attribute = prop.initializer.text
        }
      } else if (key === 'reflect') {
        reflects = prop.initializer.kind === ts.SyntaxKind.TrueKeyword
      } else if (key === 'type' && ts.isIdentifier(prop.initializer)) {
        litType = prop.initializer.text.toLowerCase()
      }
    }
  }

  return { attribute, reflects, litType }
}

function inferTypeText(
  node: ts.PropertyDeclaration | ts.GetAccessorDeclaration | ts.SetAccessorDeclaration,
  sourceFile: ts.SourceFile,
  litType: string | undefined
): string | undefined {
  if (ts.isSetAccessorDeclaration(node)) {
    const paramType = node.parameters[0]?.type
    if (paramType) return paramType.getText(sourceFile).replace(/\s+/g, ' ').trim()
  } else if (node.type) {
    return node.type.getText(sourceFile).replace(/\s+/g, ' ').trim()
  }
  if (litType) return litType
  if (ts.isPropertyDeclaration(node) && node.initializer) {
    const init = node.initializer
    if (init.kind === ts.SyntaxKind.TrueKeyword || init.kind === ts.SyntaxKind.FalseKeyword) return 'boolean'
    if (ts.isNumericLiteral(init)) return 'number'
    if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) return 'string'
  }
  return undefined
}

function extractEvents(classNode: ts.ClassDeclaration): CemEvent[] {
  const names = new Set<string>()
  const visit = (node: ts.Node) => {
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'CustomEvent' &&
      node.arguments &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      names.add(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(classNode)
  return [...names].sort(compareStrings).map(name => ({ name, type: { text: 'CustomEvent' } }))
}

function extractTemplateMetadata(sourceText: string): { slots: CemNamedItem[]; cssParts: CemNamedItem[] } {
  const slotNames = new Set<string>()
  const partNames = new Set<string>()

  for (const match of sourceText.matchAll(/<slot\b([^>]*)>/g)) {
    const attrs = match[1] ?? ''
    const nameMatch = /\bname=["']([^"']+)["']/.exec(attrs)
    slotNames.add(nameMatch ? nameMatch[1] : '')
  }

  for (const match of sourceText.matchAll(/\bpart=["']([^"']+)["']/g)) {
    for (const part of match[1].split(/\s+/)) {
      if (part && !part.includes('$')) partNames.add(part)
    }
  }

  return {
    slots: [...slotNames].sort(compareStrings).map(name => ({ name })),
    cssParts: [...partNames].sort(compareStrings).map(name => ({ name }))
  }
}

function extractCssProperties(componentDir: string): CemNamedItem[] {
  const cssProps = new Set<string>()
  if (!fs.existsSync(componentDir)) return []
  for (const entry of fs.readdirSync(componentDir)) {
    if (!entry.endsWith('.css')) continue
    const css = fs.readFileSync(path.join(componentDir, entry), 'utf8')
    for (const match of css.matchAll(/--wui-[a-z0-9-]+/g)) {
      cssProps.add(match[0])
    }
  }
  return [...cssProps].sort(compareStrings).map(name => ({ name }))
}

function usesOverlayDelayMixin(classNode: ts.ClassDeclaration, sourceFile: ts.SourceFile): boolean {
  if (!classNode.heritageClauses) return false
  for (const clause of classNode.heritageClauses) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue
    if (clause.getText(sourceFile).includes('defineOverlayDelayProps')) return true
  }
  return false
}

function parseComponentFile(filePath: string, componentsRoot: string): CemModule | null {
  const relFromComponents = path.relative(componentsRoot, filePath).split(path.sep)
  if (relFromComponents.length < 2) return null

  const sourceText = fs.readFileSync(filePath, 'utf8')
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const componentDirName = relFromComponents[0]
  const componentDir = path.join(componentsRoot, componentDirName)
  const cssProperties = extractCssProperties(componentDir)
  const { slots, cssParts } = extractTemplateMetadata(sourceText)

  const declarations: CemClassDeclaration[] = []
  const exportsList: CemExport[] = []

  for (const statement of sourceFile.statements) {
    if (!ts.isClassDeclaration(statement) || !statement.name || !isExported(statement)) continue
    const ceCall = getCallDecorator(statement, 'customElement')
    if (!ceCall || ceCall.arguments.length === 0 || !ts.isStringLiteral(ceCall.arguments[0])) continue

    const tagName = ceCall.arguments[0].text
    if (!tagName.startsWith('web-ui-')) continue

    const className = statement.name.text
    const description = extractJsDocDescription(statement, sourceFile)
    const memberMap = new Map<string, CemField>()
    const attributeMap = new Map<string, CemAttribute>()

    for (const member of statement.members) {
      if (isPrivateOrProtected(member)) continue
      if (
        !ts.isPropertyDeclaration(member) &&
        !ts.isGetAccessorDeclaration(member) &&
        !ts.isSetAccessorDeclaration(member)
      ) {
        continue
      }
      if (!ts.isIdentifier(member.name) && !ts.isStringLiteral(member.name)) continue

      const propCall = getCallDecorator(member, 'property')
      if (!propCall) continue

      const fieldName = member.name.text
      const { attribute, reflects, litType } = parsePropertyDecoratorOptions(propCall, fieldName)
      const typeText = inferTypeText(member, sourceFile, litType)
      const defaultText =
        ts.isPropertyDeclaration(member) && member.initializer
          ? member.initializer.getText(sourceFile).trim()
          : undefined
      const memberDescription = extractJsDocDescription(member, sourceFile)

      memberMap.set(fieldName, {
        kind: 'field',
        name: fieldName,
        ...(typeText ? { type: { text: typeText } } : {}),
        ...(defaultText ? { default: defaultText } : {}),
        ...(attribute !== null ? { attribute } : {}),
        ...(reflects ? { reflects: true } : {}),
        ...(memberDescription ? { description: memberDescription } : {})
      })

      if (attribute !== null) {
        attributeMap.set(attribute, {
          name: attribute,
          fieldName,
          ...(typeText ? { type: { text: typeText } } : {}),
          ...(defaultText ? { default: defaultText } : {}),
          ...(memberDescription ? { description: memberDescription } : {})
        })
      }
    }

    if (usesOverlayDelayMixin(statement, sourceFile)) {
      for (const prop of OVERLAY_DELAY_PROPS) {
        if (!memberMap.has(prop.name)) {
          memberMap.set(prop.name, {
            kind: 'field',
            name: prop.name,
            type: { text: prop.type },
            default: prop.default,
            attribute: prop.attribute,
            description: prop.description
          })
        }
        if (!attributeMap.has(prop.attribute)) {
          attributeMap.set(prop.attribute, {
            name: prop.attribute,
            fieldName: prop.name,
            type: { text: prop.type },
            default: prop.default,
            description: prop.description
          })
        }
      }
    }

    const events = extractEvents(statement)
    const members = [...memberMap.values()]
    const attributes = [...attributeMap.values()]

    declarations.push({
      kind: 'class',
      name: className,
      tagName,
      customElement: true,
      ...(description ? { description } : {}),
      superclass: { name: 'LitElement', package: 'lit' },
      ...(members.length > 0 ? { members } : {}),
      ...(attributes.length > 0 ? { attributes } : {}),
      ...(events.length > 0 ? { events } : {}),
      ...(slots.length > 0 ? { slots } : {}),
      ...(cssParts.length > 0 ? { cssParts } : {}),
      ...(cssProperties.length > 0 ? { cssProperties } : {})
    })

    const modulePath = `dist/components/${componentDirName}/index.js`
    exportsList.push(
      {
        kind: 'js',
        name: className,
        declaration: { name: className, module: modulePath }
      },
      {
        kind: 'custom-element-definition',
        name: tagName,
        declaration: { name: className, module: modulePath }
      }
    )
  }

  if (declarations.length === 0) return null

  return {
    kind: 'javascript-module',
    path: `dist/components/${componentDirName}/index.js`,
    declarations,
    exports: exportsList
  }
}

export function generateCustomElementsManifest(packageRoot: string): CustomElementsManifest {
  const componentsRoot = path.join(packageRoot, 'src', 'components')
  const files = walkTsFiles(componentsRoot)
  const moduleByPath = new Map<string, CemModule>()

  for (const filePath of files) {
    const parsed = parseComponentFile(filePath, componentsRoot)
    if (!parsed) continue
    const existing = moduleByPath.get(parsed.path)
    if (existing) {
      existing.declarations.push(...parsed.declarations)
      existing.exports.push(...parsed.exports)
    } else {
      moduleByPath.set(parsed.path, parsed)
    }
  }

  const modules = [...moduleByPath.values()].sort((a, b) => a.path.localeCompare(b.path))
  return {
    schemaVersion: '1.0.0',
    readme: '',
    modules
  }
}

export function writeCustomElementsManifest(packageRoot: string): CustomElementsManifest {
  const distDir = path.join(packageRoot, 'dist')
  fs.mkdirSync(distDir, { recursive: true })
  const manifest = generateCustomElementsManifest(packageRoot)
  const serialized = `${JSON.stringify(manifest, null, 2)}\n`
  const outPath = path.join(distDir, 'custom-elements.json')

  if (fs.existsSync(outPath) && fs.readFileSync(outPath, 'utf8') === serialized) {
    return manifest
  }

  const tmpPath = path.join(
    distDir,
    `.custom-elements.json.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  )
  try {
    fs.writeFileSync(tmpPath, serialized)
    fs.renameSync(tmpPath, outPath)
  } finally {
    fs.rmSync(tmpPath, { force: true })
  }
  return manifest
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectExecution) {
  const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  writeCustomElementsManifest(packageRoot)
}
