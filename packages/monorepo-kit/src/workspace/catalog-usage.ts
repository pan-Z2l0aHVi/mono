import fs from 'node:fs'
import path from 'node:path'

import { definePlugin, rust } from '@greypan/js-kit'

import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'
import { byCodeUnit } from '../shared/order'
import { WORKSPACE_FILE } from '../shared/workspace-root'

import { defineWorkspace, type WorkspaceApi } from './workspace'

const { andThen, err, ok } = rust

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const

interface PackageManifest {
  readonly dependencies?: Record<string, string>
  readonly devDependencies?: Record<string, string>
  readonly peerDependencies?: Record<string, string>
  readonly optionalDependencies?: Record<string, string>
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim()
  const quoted = trimmed.match(/^(?:"(?<double>[^"]*)"|'(?<single>[^']*)')\s*(?:#.*)?$/)
  if (quoted?.groups?.double !== undefined) return quoted.groups.double.trim()
  if (quoted?.groups?.single !== undefined) return quoted.groups.single.trim()
  const unquoted = trimmed.match(/^(?<value>[^#\s][^#]*?)\s*(?:#.*)?$/)
  return (unquoted?.groups?.value ?? '').trim()
}

function parseYamlMappingLine(line: string): { key: string; value: string } | null {
  const match = line.match(/^\s+(?<key>(?:"[^"]+"|'[^']+'|[^:\s#][^:#]*?))\s*:\s*(?<value>.*)$/)
  if (!match?.groups?.key) return null
  const key = unquoteYamlScalar(match.groups.key)
  if (!key) return null
  return { key, value: unquoteYamlScalar(match.groups.value ?? '') }
}

function isDefaultCatalogRef(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed === 'catalog:' || trimmed === 'catalog:default'
}

function isAllowedWorkspaceSpec(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed.startsWith('catalog:') || trimmed.startsWith('workspace:')
}

/**
 * 从 pnpm `overrides` 键提取目标包名：
 * 先按 `>` 取选择器末段，再剥离包名后的 `@version`（保留 scoped 包的首 `@`）。
 */
function extractOverridePackageName(rawKey: string): string {
  const lastSegment = rawKey.split('>').pop()?.trim() ?? ''
  if (!lastSegment) return ''
  if (lastSegment.startsWith('@')) {
    const slash = lastSegment.indexOf('/')
    if (slash < 0) return lastSegment
    const versionAt = lastSegment.indexOf('@', slash + 1)
    return versionAt < 0 ? lastSegment : lastSegment.slice(0, versionAt)
  }
  const versionAt = lastSegment.indexOf('@')
  return versionAt < 0 ? lastSegment : lastSegment.slice(0, versionAt)
}

function parseWorkspaceYamlCatalogAndOverrides(content: string): {
  catalogKeys: string[]
  overrideCatalogRefs: Set<string>
  parseErrors: string[]
} {
  const lines = content.split(/\r?\n/)
  const catalogKeys: string[] = []
  const seenCatalogKeys = new Set<string>()
  const overrideCatalogRefs = new Set<string>()
  const parseErrors: string[] = []

  let section: 'none' | 'catalog' | 'overrides' = 'none'
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.trim() || /^\s*#/.test(line)) continue

    if (!/^\s/.test(line)) {
      if (/^catalog:\s*(?:#.*)?$/.test(line)) section = 'catalog'
      else if (/^overrides:\s*(?:#.*)?$/.test(line)) section = 'overrides'
      else section = 'none'
      continue
    }

    if (section === 'catalog') {
      const entry = parseYamlMappingLine(line)
      if (!entry || !entry.value) {
        parseErrors.push(`${WORKSPACE_FILE}:${index + 1} invalid catalog entry`)
        continue
      }
      if (seenCatalogKeys.has(entry.key)) {
        parseErrors.push(`${WORKSPACE_FILE}:${index + 1} duplicate catalog entry "${entry.key}"`)
        continue
      }
      seenCatalogKeys.add(entry.key)
      catalogKeys.push(entry.key)
    } else if (section === 'overrides') {
      const entry = parseYamlMappingLine(line)
      if (!entry || !entry.value) {
        parseErrors.push(`${WORKSPACE_FILE}:${index + 1} invalid overrides entry`)
        continue
      }
      if (isDefaultCatalogRef(entry.value)) {
        const pkgName = extractOverridePackageName(entry.key)
        if (pkgName) overrideCatalogRefs.add(pkgName)
      }
    }
  }

  return { catalogKeys, overrideCatalogRefs, parseErrors }
}

/**
 * 校验 `pnpm-workspace.yaml` 顶层 `catalog:` 无重复键且每个依赖至少被引用一次，
 * 同时校验根与全部 workspace `package.json` 的 `dependencies` / `devDependencies` / `optionalDependencies`
 * 均使用 `catalog:` 或 `workspace:` 协议（`peerDependencies` 豁免）。
 */
export const defineCatalogUsage = (): Chain =>
  defineRunner()
    .use(defineWorkspace())
    .use(
      definePlugin<{ run: Run }, KitCtx & { run: Run } & WorkspaceApi>(ctx => ({
        run: () =>
          andThen(ctx.run(), () => {
            const workspaceFile = path.join(ctx.root, WORKSPACE_FILE)
            if (!fs.existsSync(workspaceFile)) return err(`deps: missing ${WORKSPACE_FILE}`)

            const yamlContent = fs.readFileSync(workspaceFile, 'utf8')
            const { catalogKeys, overrideCatalogRefs, parseErrors } = parseWorkspaceYamlCatalogAndOverrides(yamlContent)

            if (parseErrors.length > 0) return err(`deps: ${parseErrors.join('\ndeps: ')}`)

            const referenced = new Set<string>(overrideCatalogRefs)
            const manifestPaths = ['package.json', ...ctx.manifests()]
            const protocolErrors: string[] = []

            for (const manifestPath of manifestPaths) {
              const manifest = ctx.readManifest<PackageManifest>(manifestPath)
              for (const field of DEPENDENCY_FIELDS) {
                const deps = manifest[field]
                if (!deps) continue
                const enforceProtocol = field !== 'peerDependencies'
                for (const [depName, spec] of Object.entries(deps)) {
                  if (isDefaultCatalogRef(spec)) referenced.add(depName)
                  if (enforceProtocol && !isAllowedWorkspaceSpec(spec)) {
                    protocolErrors.push(
                      `${manifestPath} ${field}.${depName} must use catalog: or workspace: protocol (got "${String(spec)}")`
                    )
                  }
                }
              }
            }

            if (protocolErrors.length > 0) {
              return err(`deps: ${protocolErrors.join('\ndeps: ')}`)
            }

            if (catalogKeys.length === 0) return ok(undefined)

            const unused = [...new Set(catalogKeys)].filter(name => !referenced.has(name)).sort(byCodeUnit)
            if (unused.length > 0) {
              return err(`deps: unused pnpm-workspace.yaml catalog entries: ${unused.join(', ')}`)
            }
            return ok(undefined)
          })
      }))
    )
