import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { definePlugin, rust } from '@greypan/js-kit'

import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'
import { readJsonFile } from '../shared/config'
import { byCodeUnit } from '../shared/order'

import { listPnpmWorkspaceManifests } from './workspace'

const { andThen, err, ok } = rust

export interface PublicPackageLicensesOptions {
  /** 仅扫描以该前缀开头的公开包（如 `@greypan/`）；留空则扫描所有 `private !== true` 的 workspace 包 */
  readonly scopePrefix?: string
  /** 允许的 SPDX 许可证标识符白名单 */
  readonly allowedLicenses: readonly string[]
  /** 允许的 SPDX `WITH` 异常标识符白名单（默认空集，未显式放行的 `WITH <exception>` fail-closed 拒绝） */
  readonly allowedExceptions?: readonly string[]
  /** 按 `name@version` 精确锁定的例外表（值为豁免原因），升级版本后自动失效 */
  readonly allowedPackageExceptions?: Readonly<Record<string, string>>
}

interface PackageManifest {
  readonly name?: unknown
  readonly version?: unknown
  readonly private?: unknown
  readonly license?: unknown
  readonly dependencies?: unknown
  readonly optionalDependencies?: unknown
  readonly bundledDependencies?: unknown
  readonly bundleDependencies?: unknown
}

type SpdxToken =
  | { readonly type: 'LEFT_PAREN' }
  | { readonly type: 'RIGHT_PAREN' }
  | { readonly type: 'AND' }
  | { readonly type: 'OR' }
  | { readonly type: 'WITH' }
  | { readonly type: 'ID'; readonly value: string }

function tokenizeSpdx(expression: string): SpdxToken[] | null {
  const tokens: SpdxToken[] = []
  let index = 0

  while (index < expression.length) {
    const ch = expression[index]
    if (/\s/u.test(ch)) {
      index += 1
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'LEFT_PAREN' })
      index += 1
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'RIGHT_PAREN' })
      index += 1
      continue
    }

    const match = /^[A-Za-z0-9.+_-]+/u.exec(expression.slice(index))
    if (!match) return null

    const word = match[0]
    index += word.length

    if (word === 'AND') {
      tokens.push({ type: 'AND' })
    } else if (word === 'OR') {
      tokens.push({ type: 'OR' })
    } else if (word === 'WITH') {
      tokens.push({ type: 'WITH' })
    } else if (word === 'UNLICENSED' || word === 'SEE') {
      return null
    } else {
      tokens.push({ type: 'ID', value: word })
    }
  }

  return tokens.length > 0 ? tokens : null
}

/**
 * 严格 fail-closed 的 SPDX 表达式求值器，支持 `(`、`)`、`AND`、`OR`、`WITH`（大小写敏感）。
 * 缺失、非字符串、`UNLICENSED`、`SEE LICENSE IN ...` 或无法解析的表达式一律返回 `false`。
 */
export function isSpdxExpressionAllowed(
  expression: unknown,
  allowedLicenses: ReadonlySet<string>,
  allowedExceptions: ReadonlySet<string> = new Set()
): boolean {
  if (typeof expression !== 'string') return false
  const trimmed = expression.trim()
  if (!trimmed) return false

  const tokens = tokenizeSpdx(trimmed)
  if (!tokens) return false

  let cursor = 0

  const parsePrimary = (): boolean | null => {
    const token = tokens[cursor]
    if (!token) return null

    if (token.type === 'LEFT_PAREN') {
      cursor += 1
      const inner = parseOr()
      if (inner === null) return null
      if (tokens[cursor]?.type !== 'RIGHT_PAREN') return null
      cursor += 1
      return inner
    }

    if (token.type === 'ID') {
      cursor += 1
      if (tokens[cursor]?.type === 'WITH') {
        cursor += 1
        const exception = tokens[cursor]
        if (exception?.type !== 'ID') return null
        cursor += 1
        return allowedLicenses.has(token.value) && allowedExceptions.has(exception.value)
      }
      return allowedLicenses.has(token.value)
    }

    return null
  }

  const parseAnd = (): boolean | null => {
    let left = parsePrimary()
    if (left === null) return null

    while (tokens[cursor]?.type === 'AND') {
      cursor += 1
      const right = parsePrimary()
      if (right === null) return null
      left = left && right
    }
    return left
  }

  const parseOr = (): boolean | null => {
    let left = parseAnd()
    if (left === null) return null

    while (tokens[cursor]?.type === 'OR') {
      cursor += 1
      const right = parseAnd()
      if (right === null) return null
      left = left || right
    }
    return left
  }

  const result = parseOr()
  if (result === null || cursor !== tokens.length) return false
  return result
}

function readDependencyNames(record: unknown): string[] {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return []
  return Object.keys(record).sort(byCodeUnit)
}

function readBundledNames(manifest: PackageManifest): string[] {
  const raw = manifest.bundledDependencies ?? manifest.bundleDependencies
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is string => typeof item === 'string' && item.length > 0).sort(byCodeUnit)
}

function resolveDependencyManifest(fromManifestPath: string, depName: string, stopRoot: string): string | null {
  try {
    const req = createRequire(fromManifestPath)
    return req.resolve(`${depName}/package.json`)
  } catch {
    // 部分包在 `exports` 中未导出 `./package.json`；沿父目录 node_modules 向上回退查找。
  }

  const realOrResolve = (targetPath: string): string => {
    try {
      return fs.realpathSync(targetPath)
    } catch {
      return path.resolve(targetPath)
    }
  }
  const normalizedStop = realOrResolve(stopRoot)
  let currentDir = path.dirname(realOrResolve(fromManifestPath))
  while (true) {
    const candidate = path.join(currentDir, 'node_modules', ...depName.split('/'), 'package.json')
    if (fs.existsSync(candidate)) return candidate

    if (currentDir === normalizedStop) break
    const parent = path.dirname(currentDir)
    if (parent === currentDir) break
    currentDir = parent
  }

  return null
}

/**
 * 校验公开 workspace 包自身及其全部运行时传递依赖（`dependencies`、已安装的 `optionalDependencies`、
 * `bundledDependencies`）的 SPDX 许可证合规性；排除 `devDependencies` 与 `peerDependencies`。
 */
export const definePublicPackageLicenses = ({
  scopePrefix,
  allowedLicenses,
  allowedExceptions = [],
  allowedPackageExceptions = {}
}: PublicPackageLicensesOptions): Chain =>
  defineRunner().use(
    definePlugin<{ run: Run }, KitCtx & { run: Run }>(ctx => ({
      run: () =>
        andThen(ctx.run(), async () => {
          const allowedSet = new Set(allowedLicenses)
          const allowedExceptionSet = new Set(allowedExceptions)
          const manifests = listPnpmWorkspaceManifests(ctx.root)
          const violations: string[] = []
          let matchedCount = 0

          for (const manifestPath of manifests) {
            const manifest = readJsonFile<PackageManifest>(manifestPath)
            if (manifest.private === true) continue
            if (typeof manifest.name !== 'string' || !manifest.name) continue
            if (scopePrefix && !manifest.name.startsWith(scopePrefix)) continue
            matchedCount += 1

            const rootName = manifest.name
            const rootVersion = typeof manifest.version === 'string' ? manifest.version : 'unknown'
            const rootKey = `${rootName}@${rootVersion}`
            if (
              !allowedPackageExceptions[rootKey] &&
              !isSpdxExpressionAllowed(manifest.license, allowedSet, allowedExceptionSet)
            ) {
              violations.push(`${rootName}: disallowed or missing license ${JSON.stringify(manifest.license ?? null)}`)
            }

            const visited = new Set<string>([fs.realpathSync(manifestPath)])

            const walk = (currentManifestPath: string, currentManifest: PackageManifest, chain: readonly string[]) => {
              const requiredDeps = new Set([
                ...readDependencyNames(currentManifest.dependencies),
                ...readBundledNames(currentManifest)
              ])
              const optionalDeps = readDependencyNames(currentManifest.optionalDependencies)
              const allDeps = [...new Set([...requiredDeps, ...optionalDeps])].sort(byCodeUnit)

              for (const depName of allDeps) {
                const isOptionalOnly = !requiredDeps.has(depName)
                const resolvedPath = resolveDependencyManifest(currentManifestPath, depName, ctx.root)
                if (!resolvedPath) {
                  if (!isOptionalOnly) {
                    violations.push(`${chain.join(' -> ')} -> ${depName}: unable to resolve runtime dependency`)
                  }
                  continue
                }

                const realPath = fs.realpathSync(resolvedPath)
                if (visited.has(realPath)) continue
                visited.add(realPath)

                const depManifest = readJsonFile<PackageManifest>(realPath)
                const depIdName = typeof depManifest.name === 'string' && depManifest.name ? depManifest.name : depName
                const depVersion = typeof depManifest.version === 'string' ? depManifest.version : 'unknown'
                const depKey = `${depIdName}@${depVersion}`

                if (
                  !allowedPackageExceptions[depKey] &&
                  !isSpdxExpressionAllowed(depManifest.license, allowedSet, allowedExceptionSet)
                ) {
                  violations.push(
                    `${chain.join(' -> ')} -> ${depKey}: disallowed or missing license ${JSON.stringify(depManifest.license ?? null)}`
                  )
                }

                walk(realPath, depManifest, [...chain, depKey])
              }
            }

            walk(manifestPath, manifest, [rootName])
          }

          if (matchedCount === 0) {
            const scopeHint = scopePrefix ? ` matching scope "${scopePrefix}"` : ''
            return err(`deps: public package license check found no public workspace packages${scopeHint}`)
          }

          if (violations.length > 0) {
            const uniqueSorted = [...new Set(violations)].sort(byCodeUnit)
            return err(
              `deps: public package license check failed:\n${uniqueSorted.map(item => `  - ${item}`).join('\n')}`
            )
          }

          return ok(undefined)
        })
    }))
  )
