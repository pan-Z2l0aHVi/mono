import { readFileSync } from 'node:fs'
import path from 'node:path'

import { type Language } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { classHighlighter, highlightTree } from '@lezer/highlight'
import { describe, expect, it } from 'vite-plus/test'

import manifest from '../../manifest.json'
import {
  createIniLanguage,
  createJsonlLanguage,
  createTomlLanguage,
  EXTENSION_TO_LANGUAGE,
  loadLanguageExtension,
  resolveLanguageId,
  SUPPORTED_CODE_EXTENSIONS,
  type CodeLanguageId
} from '../languages'

function readHostCodeExtensions(): string[] {
  const previewPath = path.resolve(import.meta.dirname, '../../../../frontend/src/utils/library/preview.ts')
  const source = readFileSync(previewPath, 'utf8')
  const blockMatch = source.match(/const CODE_EXTENSIONS:[^=]*=\s*\{([\s\S]*?)\n\}/)
  if (!blockMatch) {
    throw new Error('Could not locate CODE_EXTENSIONS in host preview.ts')
  }
  const keys = [...blockMatch[1]!.matchAll(/^\s*([A-Z0-9_]+)\s*:/gm)].map(match => `.${match[1]!.toLowerCase()}`)
  return keys.sort()
}

function collectHighlights(lang: Language, source: string): Array<{ text: string; classes: string }> {
  const tree = lang.parser.parse(source)
  const out: Array<{ text: string; classes: string }> = []
  highlightTree(tree, classHighlighter, (from, to, classes) => {
    out.push({ text: source.slice(from, to), classes })
  })
  return out
}

describe('code-editor language coverage & manifest parity', () => {
  it('covers 100% of host CODE_EXTENSIONS keys in manifest fileExtensions and language map', () => {
    const hostExtensions = readHostCodeExtensions()
    expect(hostExtensions.length).toBeGreaterThanOrEqual(40)

    expect(manifest.frontend.preview.entry).toBe('dist/index.mjs')
    const manifestFileExtensions = [...manifest.frontend.preview.fileExtensions].sort()
    expect(manifestFileExtensions).toEqual(hostExtensions)
    expect([...SUPPORTED_CODE_EXTENSIONS].sort()).toEqual(hostExtensions)
    expect(manifest.id).toBe('builtin.code-editor')
  })

  it('declares localized manifest metadata for zh-CN and en without top-level duplicated text fields', () => {
    expect('name' in manifest).toBe(false)
    expect('summary' in manifest).toBe(false)
    expect('description' in manifest).toBe(false)
    expect(manifest.locales['zh-CN'].name.trim().length).toBeGreaterThan(0)
    expect(manifest.locales['zh-CN'].summary.trim().length).toBeGreaterThan(0)
    expect(manifest.locales['zh-CN'].description.trim().length).toBeGreaterThan(0)
    expect(manifest.locales.en.name.trim().length).toBeGreaterThan(0)
    expect(manifest.locales.en.summary.trim().length).toBeGreaterThan(0)
    expect(manifest.locales.en.description.trim().length).toBeGreaterThan(0)
  })

  it('resolves language ids across casings, paths, queries, and Dockerfile fallback', () => {
    expect(resolveLanguageId('/repo/src/App.TSX?raw=1#L1')).toBe('tsx')
    expect(resolveLanguageId('C:\\proj\\main.CPP')).toBe('cpp')
    expect(resolveLanguageId('/repo/Dockerfile')).toBe('dockerfile')
    expect(resolveLanguageId('/repo/app.dockerfile')).toBe('dockerfile')
    expect(resolveLanguageId('/repo/events.ndjson')).toBe('jsonl')
    expect(resolveLanguageId('/repo/config.YML')).toBe('yaml')
    expect(resolveLanguageId('/repo/notes.txt')).toBeNull()
    expect(resolveLanguageId('/repo/.gitignore')).toBeNull()
    expect(resolveLanguageId('')).toBeNull()
  })

  it('lazy-loads and caches every distinct CodeLanguageId without error', async () => {
    const distinctIds = [...new Set<CodeLanguageId>(Object.values(EXTENSION_TO_LANGUAGE))]
    for (const id of distinctIds) {
      const first = loadLanguageExtension(id)
      const second = loadLanguageExtension(id)
      expect(second).toBe(first)
      const ext = await first
      expect(ext).toBeTruthy()
      const state = EditorState.create({ doc: 'test', extensions: [ext] })
      expect(state.doc.toString()).toBe('test')
    }
  })
})

describe('boundary syntax highlighting via real Lezer/CM6 parser', () => {
  it('highlights JSONL/NDJSON per line without error bleed across lines', () => {
    const sample = [
      '{"id":1,"ok":true,"empty":null,"name":"a"}',
      '{"broken": "unterminated',
      '{"next":false,"ratio":-3.5e2}'
    ].join('\n')
    const tokens = collectHighlights(createJsonlLanguage(), sample)

    expect(tokens).toEqual(
      expect.arrayContaining([
        { text: '"id"', classes: 'tok-propertyName' },
        { text: '1', classes: 'tok-number' },
        { text: 'true', classes: 'tok-bool' },
        { text: 'null', classes: 'tok-atom' },
        { text: '"a"', classes: 'tok-string' },
        { text: '"unterminated', classes: 'tok-invalid' },
        { text: '"next"', classes: 'tok-propertyName' },
        { text: 'false', classes: 'tok-bool' },
        { text: '-3.5e2', classes: 'tok-number' }
      ])
    )
  })

  it('highlights INI sections, comments, keys, booleans, and numbers cleanly', () => {
    const sample = [
      '; top comment',
      '  # indented comment',
      '[database.primary]',
      'enabled = true',
      'port = 5432',
      'label = "main db"'
    ].join('\n')
    const tokens = collectHighlights(createIniLanguage(), sample)

    expect(tokens).toEqual(
      expect.arrayContaining([
        { text: '; top comment', classes: 'tok-comment' },
        { text: '# indented comment', classes: 'tok-comment' },
        { text: '[database.primary]', classes: 'tok-heading' },
        { text: 'enabled', classes: 'tok-propertyName' },
        { text: '=', classes: 'tok-operator' },
        { text: 'true', classes: 'tok-bool' },
        { text: '5432', classes: 'tok-number' },
        { text: '"main db"', classes: 'tok-string' }
      ])
    )
  })

  it('enforces word boundaries and multiline strings in TOML', () => {
    const sample = [
      '[[services]]',
      'enabled = true',
      'mode = true_mode',
      'note = """line 1',
      'line 2"""',
      'created = 2026-12-25T10:00:00Z'
    ].join('\n')
    const tokens = collectHighlights(createTomlLanguage(), sample)

    expect(tokens).toEqual(
      expect.arrayContaining([
        { text: '[[services]]', classes: 'tok-heading' },
        { text: 'true', classes: 'tok-bool' },
        { text: '"""line 1', classes: 'tok-string' },
        { text: 'line 2"""', classes: 'tok-string' },
        { text: '2026-12-25T10:00:00Z', classes: 'tok-atom' }
      ])
    )
    expect(tokens.filter(t => t.text === 'true' && t.classes === 'tok-bool')).toHaveLength(1)
    expect(tokens.some(t => t.text === 'true_mode' && t.classes.includes('tok-bool'))).toBe(false)
  })

  it('keeps pure C distinct from C++ keyword highlighting', async () => {
    const cLang = (await loadLanguageExtension('c')) as Language
    const cppLang = await loadLanguageExtension('cpp')
    expect(cLang).toBeTruthy()
    const cTokens = collectHighlights(cLang, 'int class = 1;')
    const cppTokens = collectHighlights((cppLang as { language: Language }).language, 'int class = 1;')
    expect(cTokens.find(t => t.text === 'class')?.classes ?? '').not.toContain('tok-keyword')
    expect(cppTokens.find(t => t.text === 'class')?.classes ?? '').toContain('tok-keyword')
  })
})
