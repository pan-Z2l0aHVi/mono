import fs from 'node:fs'
import path from 'node:path'

import ts from 'typescript'

import { readJson, walkFiles } from './policy-fs.mjs'

const DEFAULT_ZERO_RUNTIME_PACKAGES = ['packages/pi-rex-orchestrator']
const DEFAULT_ROOT_SHARED_TYPES = ['@types/node', '@types/jsdom']
const ROOT_SHARED_TYPE_DEP_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const FORBIDDEN_RUNTIME_DEP_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
  'bundledDependencies',
  'bundleDependencies'
]

function checkNoPackageNpmrc(files) {
  const errors = []
  for (const rel of files) {
    if (rel === '.npmrc') continue
    if (rel.endsWith('/.npmrc')) {
      errors.push(
        `no-package-npmrc: forbidden package-level .npmrc found at ${rel} (keep auth/registry in root .npmrc and pnpm settings in pnpm-workspace.yaml to prevent split behavior between root and package commands)`
      )
    }
  }
  return errors
}

function checkPeerDepsInDevDeps(root, files) {
  const errors = []
  for (const rel of files) {
    if (rel !== 'package.json' && !rel.endsWith('/package.json')) continue
    const pkg = readJson(path.join(root, rel))
    const peers = pkg.peerDependencies
    if (!peers || typeof peers !== 'object') continue
    const devs = pkg.devDependencies && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {}
    for (const key of Object.keys(peers)) {
      if (!Object.hasOwn(devs, key)) {
        errors.push(
          `peer-in-dev-deps: ${rel} declares peerDependency "${key}" missing from devDependencies (mirror peerDependencies in devDependencies so local builds and type-checks match the consumer contract)`
        )
      }
    }
  }
  return errors
}

function checkRootSharedTypes(root, files, sharedTypes) {
  if (sharedTypes.length === 0) return []
  const errors = []
  const rootPkgPath = path.join(root, 'package.json')
  if (!fs.existsSync(rootPkgPath)) {
    errors.push('root-shared-types: missing root package.json')
  } else {
    const rootPkg = readJson(rootPkgPath)
    const rootDevs =
      rootPkg.devDependencies && typeof rootPkg.devDependencies === 'object' && !Array.isArray(rootPkg.devDependencies)
        ? rootPkg.devDependencies
        : {}
    for (const pkgName of sharedTypes) {
      if (!Object.hasOwn(rootDevs, pkgName)) {
        errors.push(
          `root-shared-types: root package.json devDependencies must declare "${pkgName}" (shared workspace types are provided from the repository root)`
        )
      }
    }
  }

  for (const rel of files) {
    if (!rel.endsWith('/package.json')) continue
    const pkg = readJson(path.join(root, rel))
    for (const field of ROOT_SHARED_TYPE_DEP_FIELDS) {
      const deps = pkg[field]
      if (!deps || typeof deps !== 'object' || Array.isArray(deps)) continue
      for (const pkgName of sharedTypes) {
        if (Object.hasOwn(deps, pkgName)) {
          errors.push(
            `root-shared-types: ${rel} must not declare "${pkgName}" in ${field} (shared root devDependency in package.json)`
          )
        }
      }
    }
  }
  return errors
}

function inspectRuntimeSourceWithAst(filePath, source) {
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true)
  const specifiers = []
  let hasImportMetaEnv = false

  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text)
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text)
    } else if (ts.isCallExpression(node)) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require'
      if ((isDynamicImport || isRequire) && node.arguments.length > 0 && ts.isStringLiteralLike(node.arguments[0])) {
        specifiers.push(node.arguments[0].text)
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'env' &&
      ts.isMetaProperty(node.expression) &&
      node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
      node.expression.name.text === 'meta'
    ) {
      hasImportMetaEnv = true
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return { specifiers, hasImportMetaEnv }
}

function checkZeroRuntimeDepPackages(root, packageDirs) {
  const errors = []
  for (const pkgRel of packageDirs) {
    const pkgPath = path.join(root, pkgRel, 'package.json')
    if (!fs.existsSync(pkgPath)) {
      errors.push(`zero-runtime-deps: missing expected package manifest at ${pkgRel}/package.json`)
      continue
    }

    const pkg = readJson(pkgPath)
    for (const field of FORBIDDEN_RUNTIME_DEP_FIELDS) {
      const value = pkg[field]
      if (!value) continue
      const keys = Array.isArray(value) ? value : Object.keys(value)
      if (keys.length > 0) {
        errors.push(
          `zero-runtime-deps: ${pkgRel}/package.json must have zero runtime dependencies (loaded directly via jiti/node without bundling); found ${field}: [${keys.join(', ')}]`
        )
      }
    }

    for (const subdir of ['src', 'scripts']) {
      const targetDir = path.join(root, pkgRel, subdir)
      const files = walkFiles(targetDir, root)
      for (const rel of files) {
        if (!/\.(ts|mts|cts|js|mjs|cjs)$/.test(rel)) continue
        if (rel.includes('/__tests__/') || /\.(test|spec)\.(ts|mts|cts|js|mjs|cjs)$/.test(rel)) continue
        const full = path.join(root, rel)
        const source = fs.readFileSync(full, 'utf8')
        const { specifiers, hasImportMetaEnv } = inspectRuntimeSourceWithAst(full, source)
        if (hasImportMetaEnv) {
          errors.push(
            `zero-runtime-deps: ${rel} must not use build-time import.meta.env (loaded directly via jiti/node)`
          )
        }
        for (const spec of specifiers) {
          if (!spec.startsWith('node:') && !spec.startsWith('./') && !spec.startsWith('../')) {
            errors.push(
              `zero-runtime-deps: ${rel} imports external runtime specifier "${spec}" (only node: and relative imports allowed)`
            )
          }
        }
      }
    }
  }
  return errors
}

/**
 * 校验仓库卫生与包契约不变量：禁止包级 .npmrc、peerDependencies 同步列于 devDependencies、
 * 根级共享 @types 统一归口与禁子包重复声明、零运行时依赖包边界。
 *
 * @param {{
 *   zeroRuntimePackages?: readonly string[],
 *   rootSharedTypes?: readonly string[]
 * }} [options]
 */
export function defineWorkspaceHygiene(options = {}) {
  const zeroRuntimePackages = options.zeroRuntimePackages ?? DEFAULT_ZERO_RUNTIME_PACKAGES
  const rootSharedTypes = options.rootSharedTypes ?? DEFAULT_ROOT_SHARED_TYPES
  return {
    make: ctx => ({
      ...ctx,
      run: async () => {
        const files = walkFiles(ctx.root, ctx.root)
        const errors = [
          ...checkNoPackageNpmrc(files),
          ...checkPeerDepsInDevDeps(ctx.root, files),
          ...checkRootSharedTypes(ctx.root, files, rootSharedTypes),
          ...checkZeroRuntimeDepPackages(ctx.root, zeroRuntimePackages)
        ]
        return errors.length > 0 ? { ok: false, error: errors.join('\n') } : { ok: true }
      }
    })
  }
}

export const workspaceHygiene = defineWorkspaceHygiene()
