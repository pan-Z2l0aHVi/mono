import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import ts from 'typescript'

import { readJson, walkFiles } from './policy-fs.mjs'

const DEFAULT_VUE_APPS = [
  'apps/vue-web-ui-demo',
  'apps/dev-kit-demo',
  'apps/interweave/frontend',
  'apps/interweave-demo'
]
const DEFAULT_TYPE_FIXTURE_APPS = ['apps/react-web-ui-demo', 'apps/vue-web-ui-demo']
const VUE_PROBE_PATHS = ['apps/vue-web-ui-demo/src/App.vue', 'packages/web-ui/src/foo.vue']
const TS_NO_INPUTS_FOUND = 18003

function checkNoTurboWatch(root) {
  const errors = []
  for (const rel of walkFiles(root, root)) {
    if (rel !== 'package.json' && !rel.endsWith('/package.json')) continue
    const pkg = readJson(path.join(root, rel))
    const scripts = pkg.scripts
    if (!scripts || typeof scripts !== 'object') continue
    for (const [name, cmd] of Object.entries(scripts)) {
      if (typeof cmd === 'string' && /\bturbo\s+watch\b/.test(cmd)) {
        errors.push(
          `no-turbo-watch: ${rel} scripts.${name} must not use "turbo watch" (dev tasks already use built-in watchers/depsReload, and turbo watch triggers spurious restarts on git control files in linked worktrees)`
        )
      }
    }
  }
  return errors
}

function expandPnpmRun(cmd, scripts, visited) {
  return cmd.replace(/\bpnpm\s+(?:run\s+)?([a-zA-Z0-9:_-]+)/g, (full, scriptName) => {
    if (visited.has(scriptName) || typeof scripts[scriptName] !== 'string') return full
    const nextVisited = new Set(visited)
    nextVisited.add(scriptName)
    return expandPnpmRun(scripts[scriptName], scripts, nextVisited)
  })
}

function splitCommandSegments(cmd) {
  return cmd
    .split(/(?:&&|\|\||;|\n)/)
    .map(segment => segment.trim())
    .filter(Boolean)
}

function checkVueAppsRunVueTsc(root, vueApps) {
  const errors = []
  for (const appRel of vueApps) {
    const pkgPath = path.join(root, appRel, 'package.json')
    if (!fs.existsSync(pkgPath)) {
      errors.push(`vue-tsc-before-build: missing expected Vue app manifest at ${appRel}/package.json`)
      continue
    }
    const pkg = readJson(pkgPath)
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
    const rawBuild = typeof scripts.build === 'string' ? scripts.build : ''
    const effective = expandPnpmRun(rawBuild, scripts, new Set(['build']))
    const segments = splitCommandSegments(effective)

    const vueTscIdx = segments.findIndex(seg => /^vue-tsc(?:\s|$)/.test(seg))
    const vpBuildIdx = segments.findIndex(seg => /^vp\s+build(?:\s|$)/.test(seg))
    if (vueTscIdx === -1 || vpBuildIdx === -1 || vueTscIdx > vpBuildIdx) {
      errors.push(
        `vue-tsc-before-build: ${appRel}/package.json build pipeline must run vue-tsc before vp build (vp check does not type-check .vue templates)`
      )
    }
  }
  return errors
}

async function checkVueNotIgnoredInViteConfig(root, loadViteConfig) {
  const configPath = path.join(root, 'vite.config.ts')
  if (!fs.existsSync(configPath)) {
    return ['vue-lint-not-ignored: missing root vite.config.ts']
  }
  const config = loadViteConfig
    ? await loadViteConfig(configPath)
    : (await import(`${pathToFileURL(configPath).href}?t=${Date.now()}`)).default
  const patterns = config?.lint?.ignorePatterns
  if (!Array.isArray(patterns)) {
    return ['vue-lint-not-ignored: unable to resolve lint.ignorePatterns array from vite.config.ts']
  }

  const errors = []
  for (const probe of VUE_PROBE_PATHS) {
    if (patterns.some(pattern => path.matchesGlob(probe, pattern))) {
      errors.push(
        `vue-lint-not-ignored: vite.config.ts lint.ignorePatterns must not ignore .vue files (matched probe "${probe}"; ignoring .vue drops <script> block lint coverage)`
      )
    }
  }
  return errors
}

function parseTsconfigWithApi(tsconfigPath) {
  const readResult = ts.readConfigFile(tsconfigPath, fileName => ts.sys.readFile(fileName))
  if (readResult.error) {
    const msg = ts.flattenDiagnosticMessageText(readResult.error.messageText, '\n')
    return { error: `failed to read ${tsconfigPath}: ${msg}` }
  }
  const parsed = ts.parseJsonConfigFileContent(readResult.config, ts.sys, path.dirname(tsconfigPath))
  const fatalErrors = parsed.errors.filter(diag => diag.code !== TS_NO_INPUTS_FOUND)
  if (fatalErrors.length > 0) {
    const msg = fatalErrors.map(diag => ts.flattenDiagnosticMessageText(diag.messageText, '\n')).join('; ')
    return { error: `failed to parse ${tsconfigPath}: ${msg}` }
  }
  return { options: parsed.options, raw: readResult.config }
}

function checkTypeFixturesTsconfig(root, typeFixtureApps) {
  const errors = []
  for (const appRel of typeFixtureApps) {
    const appDir = path.join(root, appRel)
    const fixturesPath = path.join(appDir, 'tsconfig.type-fixtures.json')
    if (!fs.existsSync(fixturesPath)) {
      errors.push(`type-fixtures: missing ${appRel}/tsconfig.type-fixtures.json`)
      continue
    }

    const parsedFixtures = parseTsconfigWithApi(fixturesPath)
    if (parsedFixtures.error) {
      errors.push(`type-fixtures: ${parsedFixtures.error}`)
      continue
    }
    const types = parsedFixtures.options.types
    if (!Array.isArray(types) || types.length > 0) {
      errors.push(
        `type-fixtures: ${appRel}/tsconfig.type-fixtures.json must resolve to types: [] to isolate production consumer types from global test types (got ${JSON.stringify(types)})`
      )
    }

    const rootTsconfigPath = path.join(appDir, 'tsconfig.json')
    if (!fs.existsSync(rootTsconfigPath)) {
      errors.push(`type-fixtures: missing ${appRel}/tsconfig.json`)
    } else {
      const parsedRoot = parseTsconfigWithApi(rootTsconfigPath)
      if (parsedRoot.error) {
        errors.push(`type-fixtures: ${parsedRoot.error}`)
      } else {
        const refs = Array.isArray(parsedRoot.raw?.references) ? parsedRoot.raw.references : []
        const hasRef = refs.some(
          ref => typeof ref?.path === 'string' && path.resolve(appDir, ref.path) === fixturesPath
        )
        if (!hasRef) {
          errors.push(`type-fixtures: ${appRel}/tsconfig.json references must include ./tsconfig.type-fixtures.json`)
        }
      }
    }

    const vitestTsconfigPath = path.join(appDir, 'tsconfig.vitest.json')
    if (!fs.existsSync(vitestTsconfigPath)) {
      errors.push(`type-fixtures: missing ${appRel}/tsconfig.vitest.json`)
    } else {
      const parsedVitest = parseTsconfigWithApi(vitestTsconfigPath)
      if (parsedVitest.error) {
        errors.push(`type-fixtures: ${parsedVitest.error}`)
      } else {
        const excludes = Array.isArray(parsedVitest.raw?.exclude) ? parsedVitest.raw.exclude : []
        const excludesFixtures = excludes.some(
          item =>
            typeof item === 'string' &&
            path.matchesGlob('src/__tests__/type-fixtures/sample.ts', item.replace(/^\.\//, ''))
        )
        if (!excludesFixtures) {
          errors.push(`type-fixtures: ${appRel}/tsconfig.vitest.json must exclude type-fixtures/**`)
        }
      }
    }
  }
  return errors
}

/**
 * 校验工具链配置不变量：禁止 turbo watch、Vue 应用在 vp build 前执行 vue-tsc、vite.config.ts 不忽略 .vue、type-fixtures tsconfig 保持 types: [] 及接线完整。
 *
 * @param {{
 *   vueApps?: readonly string[],
 *   typeFixtureApps?: readonly string[],
 *   loadViteConfig?: (configPath: string) => Promise<unknown>
 * }} [options]
 */
export function defineToolchainGuards(options = {}) {
  const vueApps = options.vueApps ?? DEFAULT_VUE_APPS
  const typeFixtureApps = options.typeFixtureApps ?? DEFAULT_TYPE_FIXTURE_APPS
  return {
    make: ctx => ({
      ...ctx,
      run: async () => {
        const errors = [
          ...checkNoTurboWatch(ctx.root),
          ...checkVueAppsRunVueTsc(ctx.root, vueApps),
          ...(await checkVueNotIgnoredInViteConfig(ctx.root, options.loadViteConfig)),
          ...checkTypeFixturesTsconfig(ctx.root, typeFixtureApps)
        ]
        return errors.length > 0 ? { ok: false, error: errors.join('\n') } : { ok: true }
      }
    })
  }
}

export const toolchainGuards = defineToolchainGuards()
