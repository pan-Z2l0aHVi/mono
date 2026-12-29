import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { generateCustomElementsManifest, writeCustomElementsManifest } from '../../scripts/generate-cem'

const packageRoot = path.resolve(import.meta.dirname, '..', '..')
const componentsRoot = path.join(packageRoot, 'src', 'components')
const cemPath = path.join(packageRoot, 'dist', 'custom-elements.json')
const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')

function collectDeclaredTagNames(directory: string): string[] {
  const tags = new Set<string>()
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '__tests__') continue
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
        const content = fs.readFileSync(fullPath, 'utf8')
        const blockMatch = /interface\s+HTMLElementTagNameMap\s*\{([\s\S]*?)\}/.exec(content)
        if (!blockMatch) continue
        for (const match of blockMatch[1].matchAll(/['"](web-ui-[a-z0-9-]+)['"]\s*:/g)) {
          tags.add(match[1])
        }
      }
    }
  }
  walk(directory)
  return [...tags].sort((a, b) => a.localeCompare(b))
}

describe('custom-elements.json manifest', () => {
  const manifest = generateCustomElementsManifest(packageRoot)
  const declarations = manifest.modules.flatMap(mod => mod.declarations)
  const manifestTags = declarations.map(decl => decl.tagName).sort((a, b) => a.localeCompare(b))

  it('produces schema v1.0.0 matching all public HTMLElementTagNameMap tags', () => {
    const expectedTags = collectDeclaredTagNames(componentsRoot)
    expect(manifest.schemaVersion).toBe('1.0.0')
    expect(manifestTags).toEqual(expectedTags)
    expect(manifestTags).not.toContain('web-ui-image-preview')
  })

  it('includes defineOverlayDelayProps attributes without false reflect flag', () => {
    const overlayTags = [
      'web-ui-autocomplete',
      'web-ui-combobox',
      'web-ui-dropdown',
      'web-ui-multi-select',
      'web-ui-popover',
      'web-ui-select',
      'web-ui-tooltip'
    ]
    for (const tag of overlayTags) {
      const decl = declarations.find(item => item.tagName === tag)
      expect(decl, `missing declaration for ${tag}`).toBeDefined()
      const attrNames = (decl?.attributes ?? []).map(attr => attr.name)
      expect(attrNames).toContain('show-delay')
      expect(attrNames).toContain('hide-delay')
      const showDelayField = (decl?.members ?? []).find(member => member.name === 'showDelay')
      const hideDelayField = (decl?.members ?? []).find(member => member.name === 'hideDelay')
      expect(showDelayField?.reflects).toBeUndefined()
      expect(hideDelayField?.reflects).toBeUndefined()
    }
  })

  it('preserves setter parameter types on @property setters', () => {
    const spinner = declarations.find(item => item.tagName === 'web-ui-spinner')
    const variant = (spinner?.members ?? []).find(member => member.name === 'variant')
    expect(variant?.type?.text).toBe('SpinnerVariant')
  })

  it('emits valid js and custom-element-definition exports for every module', () => {
    for (const mod of manifest.modules) {
      expect(mod.kind).toBe('javascript-module')
      expect(mod.path).toMatch(/^dist\/components\/[^/]+\/index\.js$/)
      for (const decl of mod.declarations) {
        expect(mod.exports).toContainEqual({
          kind: 'js',
          name: decl.name,
          declaration: { name: decl.name, module: mod.path }
        })
        expect(mod.exports).toContainEqual({
          kind: 'custom-element-definition',
          name: decl.tagName,
          declaration: { name: decl.name, module: mod.path }
        })
      }
    }
  })

  it.runIf(fs.existsSync(cemPath) || isCI)(
    'matches built dist/custom-elements.json and resolves every module path on disk',
    () => {
      const built = JSON.parse(fs.readFileSync(cemPath, 'utf8'))
      expect(built).toEqual(manifest)
      for (const mod of built.modules) {
        expect(fs.existsSync(path.join(packageRoot, mod.path)), `missing dist module ${mod.path}`).toBe(true)
      }
    }
  )

  it('writes custom-elements.json atomically and skips unchanged rewrites', () => {
    const tmpPkg = fs.mkdtempSync(path.join(os.tmpdir(), 'web-ui-cem-write-'))
    try {
      const compDir = path.join(tmpPkg, 'src', 'components', 'sample')
      fs.mkdirSync(compDir, { recursive: true })
      const compFile = path.join(compDir, 'index.ts')
      fs.writeFileSync(
        compFile,
        [
          "import { LitElement } from 'lit'",
          "import { customElement, property } from 'lit/decorators.js'",
          "@customElement('web-ui-sample')",
          'export class WebUiSample extends LitElement {',
          '  @property({ type: Boolean }) disabled = false',
          '}',
          ''
        ].join('\n')
      )

      writeCustomElementsManifest(tmpPkg)
      const outPath = path.join(tmpPkg, 'dist', 'custom-elements.json')
      expect(fs.existsSync(outPath)).toBe(true)
      const firstJson = JSON.parse(fs.readFileSync(outPath, 'utf8'))
      expect(firstJson.modules[0]?.declarations[0]?.tagName).toBe('web-ui-sample')
      expect(firstJson.modules[0]?.declarations[0]?.attributes?.map((a: { name: string }) => a.name)).toEqual([
        'disabled'
      ])

      // Pin mtime to the past and re-run with identical source: file should not be rewritten.
      const past = new Date(2020, 0, 1)
      fs.utimesSync(outPath, past, past)
      writeCustomElementsManifest(tmpPkg)
      expect(fs.statSync(outPath).mtimeMs).toBe(past.getTime())

      // Update source component and re-run: file should refresh with new attribute.
      fs.writeFileSync(
        compFile,
        [
          "import { LitElement } from 'lit'",
          "import { customElement, property } from 'lit/decorators.js'",
          "@customElement('web-ui-sample')",
          'export class WebUiSample extends LitElement {',
          '  @property({ type: Boolean }) disabled = false',
          "  @property({ type: String }) label = ''",
          '}',
          ''
        ].join('\n')
      )
      writeCustomElementsManifest(tmpPkg)
      const secondJson = JSON.parse(fs.readFileSync(outPath, 'utf8'))
      expect(secondJson.modules[0]?.declarations[0]?.attributes?.map((a: { name: string }) => a.name)).toEqual([
        'disabled',
        'label'
      ])
      expect(fs.readdirSync(path.join(tmpPkg, 'dist')).filter(name => name.startsWith('.custom-elements'))).toEqual([])
    } finally {
      fs.rmSync(tmpPkg, { recursive: true, force: true })
    }
  })
})
