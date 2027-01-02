import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import * as generatedEvents from '../../../../bindings/events'

const SERVICES_DIR = resolve(import.meta.dirname, '../..')

function collectServiceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      results.push(...collectServiceFiles(full))
    } else if (extname(entry) === '.ts' && !entry.endsWith('.spec.ts') && !entry.endsWith('.test.ts')) {
      results.push(full)
    }
  }
  return results
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?<!:)\/\/.*$/gm, '')
}

function collectBindingsEventImports(source: string): Set<string> {
  const imported = new Set<string>()
  const importRe = /import\s*\{([^}]+)\}\s*from\s*['"][^'"]*\/bindings\/events['"]/g
  for (const match of source.matchAll(importRe)) {
    const specifiers = match[1]?.split(',') ?? []
    for (const raw of specifiers) {
      const cleaned = raw.replace(/^\s*type\s+/, '').trim()
      if (!cleaned) continue
      const aliasParts = cleaned.split(/\s+as\s+/)
      const localName = (aliasParts[1] ?? aliasParts[0])?.trim()
      if (localName) imported.add(localName)
    }
  }
  return imported
}

// 轻量源码扫描守卫：覆盖具名 Events.On/Once 与具名 bindings/events 导入。
function findEventsOnViolations(source: string, fileLabel: string): { calls: number; violations: string[] } {
  const stripped = stripComments(source)
  const importedEvents = collectBindingsEventImports(stripped)
  const callRe = /\bEvents\.(?:On|Once)\s*\(\s*([^,\n)]+)/g
  const violations: string[] = []
  let calls = 0

  for (const match of stripped.matchAll(callRe)) {
    calls += 1
    const firstArg = (match[1] ?? '').trim()
    if (/^['"`]/.test(firstArg)) {
      violations.push(`${fileLabel}: Events.On/Once 首参禁止字符串字面量 (${firstArg})`)
      continue
    }
    if (!/^[A-Za-z_$][\w$]*$/.test(firstArg) || !importedEvents.has(firstArg)) {
      violations.push(`${fileLabel}: Events.On/Once 首参须引用自 bindings/events 生成常量 (${firstArg})`)
    }
  }

  return { calls, violations }
}

// 事件名由 Go 侧 events.go 的 RegisterEvent 生成；这里钉住全部线上字符串，增删改名必须同步更新契约测试。
describe('Wails 生成事件名契约', () => {
  it('生成的全部事件常量与 Go events.go 注册名称一致', () => {
    expect({ ...generatedEvents }).toEqual({
      ExtensionsCustomEvent: 'extensions:custom-event',
      ExtensionsEvent: 'extensions:event',
      LibraryChanged: 'library:changed',
      LibraryDownloadProgress: 'library:download-progress',
      LibraryFilesDropped: 'library:files-dropped',
      LibraryPreviewsRevoked: 'library:previews-revoked',
      LibraryResourceBatchProgress: 'library:resource-batch-progress',
      LibraryRssFeedChanged: 'library:rss-feed-changed',
      LibrarySourceAvailabilityChanged: 'library:source-availability-changed',
      LibrarySyncBatchApplied: 'library:sync-batch-applied',
      LibrarySyncFolderChanged: 'library:sync-folder-changed',
      LibraryUiFilterCommand: 'library:ui-filter-command',
      LibraryUrlsDropped: 'library:urls-dropped',
      McpStatusChanged: 'mcp:status-changed',
      MenuCommand: 'menu:command',
      MenuTreeChanged: 'menu:tree-changed',
      SettingsChanged: 'settings:changed'
    })
  })

  it('frontend/src/services/** 中所有 Events.On/Once 均引用 bindings/events 常量而非字面量或本地常量', () => {
    const files = collectServiceFiles(SERVICES_DIR)
    expect(files.length).toBeGreaterThan(0)

    let totalCalls = 0
    const violations: string[] = []
    for (const file of files) {
      const rel = relative(SERVICES_DIR, file)
      const result = findEventsOnViolations(readFileSync(file, 'utf8'), rel)
      totalCalls += result.calls
      violations.push(...result.violations)
    }

    // 与 services/ 下全部 17 处 Events.On 订阅严格对齐，防扫描失效或静默漏检。
    expect(totalCalls).toBe(17)
    expect(violations).toEqual([])
  })

  it('守卫扫描器能够拦截字符串字面量与未从 bindings/events 导入的本地常量', () => {
    const literalCase = findEventsOnViolations(
      `import { Events } from '@wailsio/runtime'\nEvents.On('library:download-progress', () => {})`,
      'fixture-literal.ts'
    )
    expect(literalCase.calls).toBe(1)
    expect(literalCase.violations).toEqual([
      `fixture-literal.ts: Events.On/Once 首参禁止字符串字面量 ('library:download-progress')`
    ])

    const localConstCase = findEventsOnViolations(
      `import { Events } from '@wailsio/runtime'\nconst MCP_EVENT = 'mcp:status-changed'\nEvents.On(MCP_EVENT, () => {})`,
      'fixture-local-const.ts'
    )
    expect(localConstCase.calls).toBe(1)
    expect(localConstCase.violations).toEqual([
      'fixture-local-const.ts: Events.On/Once 首参须引用自 bindings/events 生成常量 (MCP_EVENT)'
    ])
  })
})
