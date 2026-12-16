import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

import { definePlugin, rust } from '@greypan/js-kit'

import { defineExec, type ExecApi } from '../exec/exec'
import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'

import { defineWorkspace, type WorkspaceApi } from './workspace'

const { andThen, err, ok } = rust

/**
 * 本检查读到的 package.json 字段；其余字段不参与检查，保持 unknown。
 */
interface PackageManifest {
  name?: string
  private?: boolean
  license?: unknown
  files?: string[]
  sideEffects?: unknown
  exports?: unknown
  dependencies?: Record<string, unknown>
  optionalDependencies?: Record<string, unknown>
  peerDependencies?: Record<string, unknown>
}

interface TarInspectionResult {
  files: string[]
  packageJsonRaw: string | null
}

const DISALLOWED_PACKED_PROTOCOL = /^(?:workspace|catalog|npm|link|file):/
const PACKED_NODE_MODULES_PATH = /(?:^|\/)node_modules\//
const PACKED_SOURCEMAP_FILE = /\.map$/i

function isCIEnv(value: string | undefined): boolean {
  return !['', '0', 'false'].includes(value ?? '')
}
const RUNTIME_EXPORT_CONDITIONS = new Set([
  'import',
  'require',
  'default',
  'node',
  'browser',
  'module',
  'development',
  'production',
  'deno',
  'bun',
  'worker',
  'edge-light',
  'react-native'
])
const INTERNAL_DEP_FIELDS = ['dependencies', 'optionalDependencies'] as const
const PACKED_DEP_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const

function walk(directory: string): string[] {
  if (!fs.existsSync(directory)) return []
  const files: string[] = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(file))
    else files.push(file)
  }
  return files
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function patternMatches(files: readonly string[], target: string): string[] {
  const expression = new RegExp(`^${escapeRegExp(target).replaceAll('\\*', '.*')}$`)
  return files.filter(file => expression.test(file))
}

function filesInPackageRoot(packageRoot: string): string[] {
  return walk(packageRoot).map(file => `./${path.relative(packageRoot, file).split(path.sep).join('/')}`)
}

function collectTargets(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (!value || typeof value !== 'object') return []
  return Object.values(value).flatMap(collectTargets)
}

function checkExportConditionOrder(value: unknown, packageName: string, subpath: string, errors: string[]): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const branch of value) checkExportConditionOrder(branch, packageName, subpath, errors)
    return
  }

  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  const typesIndex = keys.indexOf('types')
  if (typesIndex !== -1) {
    const firstRuntimeIndex = keys.findIndex(key => RUNTIME_EXPORT_CONDITIONS.has(key))
    if (firstRuntimeIndex !== -1 && typesIndex > firstRuntimeIndex) {
      errors.push(
        `${packageName}: export "${subpath}" must place "types" before runtime condition "${keys[firstRuntimeIndex]}"`
      )
    }
  }

  for (const [key, nested] of Object.entries(record)) {
    const nextSubpath = key.startsWith('.') ? key : subpath
    checkExportConditionOrder(nested, packageName, nextSubpath, errors)
  }
}

function isZeroBlock(buffer: Uint8Array, offset: number): boolean {
  for (let i = 0; i < 512; i += 1) {
    if (buffer[offset + i] !== 0) return false
  }
  return true
}

function readCString(buffer: Buffer, start: number, length: number): string {
  const slice = buffer.subarray(start, start + length)
  const nulIndex = slice.indexOf(0)
  const end = nulIndex === -1 ? slice.length : nulIndex
  return slice.subarray(0, end).toString('utf8')
}

function parsePaxPath(payload: Buffer): string | null {
  let cursor = 0
  while (cursor < payload.length) {
    const spaceIndex = payload.indexOf(0x20, cursor)
    if (spaceIndex === -1) break
    const lengthText = payload.subarray(cursor, spaceIndex).toString('ascii')
    const recordLength = Number.parseInt(lengthText, 10)
    if (!Number.isFinite(recordLength) || recordLength <= 0) break
    const recordEnd = cursor + recordLength
    if (recordEnd > payload.length) break
    const recordBody = payload
      .subarray(spaceIndex + 1, recordEnd)
      .toString('utf8')
      .replace(/\n$/, '')
    if (recordBody.startsWith('path=')) return recordBody.slice('path='.length)
    cursor = recordEnd
  }
  return null
}

// cspell:ignore ustar
/**
 * 纯 Node 内置实现的 tar 字节流解析器：提取归档中的普通文件路径与 `package/package.json` 原文。
 * 遇到 PAX 扩展头（`x`/`g`）或 GNU 长路径头（`L`）按 512B 对齐跳过头负载，并支持 ustar `prefix` 拼接。
 */
export function parseTarBuffer(buffer: Buffer): TarInspectionResult {
  const files: string[] = []
  let packageJsonRaw: string | null = null
  let offset = 0
  let pendingPaxPath: string | null = null
  let pendingGnuLongName: string | null = null

  while (offset < buffer.length) {
    if (offset + 512 > buffer.length) {
      throw new Error('truncated tar header')
    }
    if (isZeroBlock(buffer, offset)) break

    const name = readCString(buffer, offset, 100)
    const sizeText = readCString(buffer, offset + 124, 12).trim()
    if (sizeText.length > 0 && !/^[0-7]+$/.test(sizeText)) {
      throw new Error(`invalid tar entry size: ${sizeText}`)
    }
    const size = sizeText.length > 0 ? Number.parseInt(sizeText, 8) : 0
    const rawTypeFlag = buffer[offset + 156]
    const typeFlag = rawTypeFlag === 0 ? '0' : String.fromCharCode(rawTypeFlag)
    const magic = readCString(buffer, offset + 257, 6)
    const prefix = magic === 'ustar' ? readCString(buffer, offset + 345, 155) : ''

    const dataStart = offset + 512
    const paddedSize = Math.ceil(size / 512) * 512
    const nextOffset = dataStart + paddedSize
    if (dataStart + size > buffer.length || nextOffset > buffer.length) {
      throw new Error(`truncated tar payload for entry: ${name || '<unnamed>'}`)
    }

    const payload = buffer.subarray(dataStart, dataStart + size)

    if (typeFlag === 'x') {
      pendingPaxPath = parsePaxPath(payload)
      offset = nextOffset
      continue
    }
    if (typeFlag === 'g') {
      offset = nextOffset
      continue
    }
    if (typeFlag === 'L') {
      pendingGnuLongName = readCString(payload, 0, payload.length)
      offset = nextOffset
      continue
    }

    const rawPath = pendingPaxPath ?? pendingGnuLongName ?? (prefix ? `${prefix}/${name}` : name)
    pendingPaxPath = null
    pendingGnuLongName = null

    if (typeFlag === '0') {
      const normalized = rawPath.replace(/^\.\//, '').replace(/^package\//, '')
      if (normalized.length > 0) {
        files.push(`./${normalized}`)
        if (normalized === 'package.json') {
          packageJsonRaw = payload.toString('utf8')
        }
      }
    }

    offset = nextOffset
  }

  return { files, packageJsonRaw }
}

function inspectTarball(tgzPath: string): TarInspectionResult {
  const tarBuffer = zlib.gunzipSync(fs.readFileSync(tgzPath))
  return parseTarBuffer(tarBuffer)
}

function formatPackFailureDetail(stderr: string, stdout: string): string {
  if (stderr) return stderr
  const trimmedStdout = stdout.trim()
  if (!trimmedStdout) return ''
  try {
    const parsed = JSON.parse(trimmedStdout) as { error?: { message?: unknown } }
    if (typeof parsed.error?.message === 'string' && parsed.error.message.trim().length > 0) {
      return parsed.error.message.trim()
    }
  } catch {
    // fall through to raw stdout
  }
  return trimmedStdout
}

function resolveTarballPath(tmpDir: string, stdout: string): string | null {
  try {
    const parsed = JSON.parse(stdout) as { filename?: unknown }
    if (typeof parsed.filename === 'string' && parsed.filename.length > 0) {
      const candidate = path.resolve(tmpDir, parsed.filename)
      if (fs.existsSync(candidate)) return candidate
    }
  } catch {
    // fallback to scanning tmpDir below
  }

  const tarballs = fs.readdirSync(tmpDir).filter(entry => entry.endsWith('.tgz'))
  if (tarballs.length === 1) return path.join(tmpDir, tarballs[0])
  return null
}

/**
 * 发布包的对外契约：通过真实 `pnpm pack` 产出的 tarball 验证 `files` 白名单、`sideEffects`、`exports` 目标与 `types` 条件顺序、
 * 内部依赖协议与 packed `package.json` 协议防泄漏、以及 `license` 与 `LICENSE` 文件落地。
 * 链上以 `pack: ` 起头归因，逐条列出违约，不因第一个失败而跳过其余包。
 */
export const definePackageContract = (): Chain =>
  defineRunner()
    .use(defineExec())
    .use(defineWorkspace())
    .use(
      definePlugin<{ run: Run }, KitCtx & { run: Run } & ExecApi & WorkspaceApi>(ctx => ({
        run: () =>
          andThen(ctx.run(), async () => {
            const errors: string[] = []
            const manifestEntries = ctx.manifests().map(manifestFile => {
              const packageRoot = path.dirname(path.join(ctx.root, manifestFile))
              const manifest = ctx.readManifest<PackageManifest>(manifestFile)
              const packageName = manifest.name ?? path.relative(ctx.root, packageRoot).split(path.sep).join('/')
              return { manifestFile, packageRoot, manifest, packageName }
            })

            const publicPackageNames = new Set<string>()
            for (const { manifest } of manifestEntries) {
              if (manifest.private !== true && typeof manifest.name === 'string' && manifest.name.length > 0) {
                publicPackageNames.add(manifest.name)
              }
            }

            function packAndInspect(packageRoot: string, packageName: string): TarInspectionResult | null {
              const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'package-contract-'))
              try {
                const result = ctx.exec(
                  ctx.pnpm,
                  ['--dir', packageRoot, 'pack', '--pack-destination', tmpDir, '--json'],
                  { stdio: ['ignore', 'pipe', 'pipe'] }
                )
                const detail = formatPackFailureDetail(result.stderr?.trim() ?? '', result.stdout ?? '')
                if (!result.ok) {
                  errors.push(`${packageName}: pnpm pack failed${detail ? `: ${detail}` : ''}`)
                  return null
                }

                const tgzPath = resolveTarballPath(tmpDir, result.stdout)
                if (!tgzPath) {
                  errors.push(`${packageName}: pnpm pack did not produce a tarball in temporary directory`)
                  return null
                }

                try {
                  return inspectTarball(tgzPath)
                } catch (error) {
                  const message = error instanceof Error ? error.message : String(error)
                  errors.push(`${packageName}: failed to inspect packed tarball: ${message}`)
                  return null
                }
              } finally {
                fs.rmSync(tmpDir, { recursive: true, force: true })
              }
            }

            for (const { packageRoot, manifest, packageName } of manifestEntries) {
              if (manifest.private === true) continue

              if (!fs.existsSync(path.join(packageRoot, 'README.md')))
                errors.push(`${packageName}: missing consumer README.md`)
              if (!Array.isArray(manifest.files) || manifest.files.length === 0)
                errors.push(`${packageName}: published package requires a non-empty files allowlist`)

              for (const field of INTERNAL_DEP_FIELDS) {
                const deps = manifest[field]
                if (!deps || typeof deps !== 'object') continue
                for (const [depName, spec] of Object.entries(deps)) {
                  if (publicPackageNames.has(depName) && spec !== 'workspace:^') {
                    errors.push(
                      `${packageName}: internal public dependency "${depName}" in ${field} must use "workspace:^" (found "${String(spec)}")`
                    )
                  }
                }
              }

              checkExportConditionOrder(manifest.exports, packageName, '.', errors)

              const packageFiles = filesInPackageRoot(packageRoot)
              const packed = packAndInspect(packageRoot, packageName)
              const packedFiles = packed?.files ?? []

              for (const filePattern of manifest.files ?? []) {
                if (
                  patternMatches(packageFiles, `./${filePattern}/**`).length === 0 &&
                  !packageFiles.includes(`./${filePattern}`)
                ) {
                  errors.push(`${packageName}: files entry is missing from package root: ${filePattern}`)
                }
              }

              const sideEffects = Array.isArray(manifest.sideEffects) ? manifest.sideEffects : []
              for (const pattern of sideEffects) {
                if (typeof pattern !== 'string' || !pattern.startsWith('./')) {
                  errors.push(`${packageName}: sideEffects entry must be a package-relative path: ${String(pattern)}`)
                } else if (packed && patternMatches(packedFiles, pattern).length === 0) {
                  errors.push(`${packageName}: sideEffects pattern has no matching packed file: ${pattern}`)
                }
              }

              for (const target of new Set(collectTargets(manifest.exports))) {
                if (!target.startsWith('./')) {
                  errors.push(`${packageName}: export target must be package-relative: ${target}`)
                  continue
                }
                if (patternMatches(packageFiles, target).length === 0)
                  errors.push(`${packageName}: export target is missing from package root: ${target}`)
                if (packed && patternMatches(packedFiles, target).length === 0)
                  errors.push(`${packageName}: export target is missing from the packed artifact: ${target}`)
              }

              if (!packed) continue

              if (packed.packageJsonRaw === null) {
                errors.push(`${packageName}: packed tarball is missing package/package.json`)
                continue
              }

              let packedManifest: PackageManifest
              try {
                packedManifest = JSON.parse(packed.packageJsonRaw) as PackageManifest
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                errors.push(`${packageName}: failed to parse packed package.json: ${message}`)
                continue
              }

              for (const field of PACKED_DEP_FIELDS) {
                const deps = packedManifest[field]
                if (!deps || typeof deps !== 'object') continue
                for (const [depName, spec] of Object.entries(deps)) {
                  if (typeof spec === 'string' && DISALLOWED_PACKED_PROTOCOL.test(spec)) {
                    errors.push(`${packageName}: packed ${field} "${depName}" contains disallowed protocol: ${spec}`)
                  }
                }
              }

              const license = typeof packedManifest.license === 'string' ? packedManifest.license.trim() : ''
              if (license.length === 0) {
                errors.push(`${packageName}: published package requires a non-empty license field`)
              } else if (license !== 'UNLICENSED' && !packedFiles.some(file => /^\.\/license[^/]*$/i.test(file))) {
                errors.push(`${packageName}: published package is missing a LICENSE file in the packed artifact`)
              }

              const leakedNodeModules = packedFiles.filter(file => PACKED_NODE_MODULES_PATH.test(file))
              if (leakedNodeModules.length > 0) {
                errors.push(
                  `${packageName}: packed artifact contains node_modules paths (${leakedNodeModules.slice(0, 3).join(', ')})`
                )
              }

              if (isCIEnv(ctx.env.CI)) {
                const packedMaps = packedFiles.filter(file => PACKED_SOURCEMAP_FILE.test(file))
                if (packedMaps.length > 0) {
                  errors.push(
                    `${packageName}: CI packed artifact must not contain sourcemap files (${packedMaps.slice(0, 3).join(', ')})`
                  )
                }
              }
            }

            if (errors.length > 0)
              return err(
                `pack: ${errors.length} published package contract violation(s):\n${errors.map(e => `- ${e}`).join('\n')}`
              )
            return ok(undefined)
          })
      }))
    )
