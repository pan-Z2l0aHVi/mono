import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { BROWSER_LIST, BROWSER_TARGET } from '@greypan/monorepo-kit/vite'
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
const ATTACHMENTS_DIR = '.vitest-attachments'
const MAX_TURBO_WORKERS = 2
const GO_TEST_WRAPPER_REL = 'scripts/lib/run-go-test.mjs'
const GO_TEST_WRAPPER_TURBO_INPUT = `$TURBO_ROOT$/${GO_TEST_WRAPPER_REL}`
const DIRECT_GO_TEST_RE = /(?:^|[\s"'`])(?:[^\s"'`]*[/\\])?go(?:\.exe)?\s+test(?:\s|$|["'`])/
const GO_TEST_WRAPPER_RE =
  /(?:^|\s)node(?:\.exe)?\s+(?:["']([^"']*run-go-test\.mjs)["']|([^\s"']*run-go-test\.mjs))(?:\s|$)/
const VITEST_CONFIG_CANDIDATES = [
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.mjs',
  'vitest.config.ts',
  'vitest.config.mts',
  'vitest.config.mjs'
]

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

function unwrapExpression(expr) {
  let current = expr
  while (
    current &&
    (ts.isParenthesizedExpression(current) || ts.isSatisfiesExpression(current) || ts.isAsExpression(current))
  ) {
    current = current.expression
  }
  return current
}

function getPropertyNameText(name) {
  if (!name) return undefined
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text
  return undefined
}

function getObjectProperty(obj, key) {
  for (const prop of obj.properties) {
    if (
      (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) &&
      getPropertyNameText(prop.name) === key
    ) {
      return prop
    }
  }
  return undefined
}

function extractConfigObjectLiteral(sourceFile) {
  for (const stmt of sourceFile.statements) {
    if (!ts.isExportAssignment(stmt) || stmt.isExportEquals) continue
    let expr = unwrapExpression(stmt.expression)
    if (
      ts.isCallExpression(expr) &&
      ts.isIdentifier(expr.expression) &&
      expr.expression.text === 'defineConfig' &&
      expr.arguments.length > 0
    ) {
      expr = unwrapExpression(expr.arguments[0])
    }
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
      if (ts.isBlock(expr.body)) {
        for (const bodyStmt of expr.body.statements) {
          if (ts.isReturnStatement(bodyStmt) && bodyStmt.expression) {
            const ret = unwrapExpression(bodyStmt.expression)
            if (ts.isObjectLiteralExpression(ret)) return ret
          }
        }
      } else {
        const ret = unwrapExpression(expr.body)
        if (ts.isObjectLiteralExpression(ret)) return ret
      }
    } else if (ts.isObjectLiteralExpression(expr)) {
      return expr
    }
  }
  return undefined
}

function isMatchingBrowserTargetExpr(expr) {
  const unwrapped = unwrapExpression(expr)
  if (!unwrapped) return false
  if (ts.isIdentifier(unwrapped) && unwrapped.text === 'BROWSER_TARGET') return true
  if (ts.isArrayLiteralExpression(unwrapped)) {
    if (
      unwrapped.elements.length === 1 &&
      ts.isSpreadElement(unwrapped.elements[0]) &&
      ts.isIdentifier(unwrapped.elements[0].expression) &&
      unwrapped.elements[0].expression.text === 'BROWSER_TARGET'
    ) {
      return true
    }
    const literals = []
    for (const el of unwrapped.elements) {
      if (!ts.isStringLiteral(el)) return false
      literals.push(el.text)
    }
    return literals.length === BROWSER_TARGET.length && literals.every((item, idx) => item === BROWSER_TARGET[idx])
  }
  return false
}

function checkBrowserslistAndPackTarget(root) {
  const errors = []
  for (const rel of walkFiles(root, root)) {
    if (rel !== 'package.json' && !rel.endsWith('/package.json')) continue
    const pkg = readJson(path.join(root, rel))
    if (pkg.browserslist === undefined) continue

    const matchesList =
      Array.isArray(pkg.browserslist) &&
      pkg.browserslist.length === BROWSER_LIST.length &&
      pkg.browserslist.every((item, idx) => item === BROWSER_LIST[idx])
    if (!matchesList) {
      errors.push(`browserslist-parity: ${rel} browserslist must match BROWSER_LIST (${JSON.stringify(BROWSER_LIST)})`)
    }

    if (pkg.private === true) continue
    const dirRel = path.posix.dirname(rel)
    const viteRel = dirRel === '.' ? 'vite.config.ts' : `${dirRel}/vite.config.ts`
    const viteAbs = path.join(root, viteRel)
    if (!fs.existsSync(viteAbs)) continue

    const source = fs.readFileSync(viteAbs, 'utf8')
    const sf = ts.createSourceFile(viteAbs, source, ts.ScriptTarget.Latest, true)
    const configObj = extractConfigObjectLiteral(sf)
    const packProp = configObj ? getObjectProperty(configObj, 'pack') : undefined
    const packObj = packProp && ts.isPropertyAssignment(packProp) ? unwrapExpression(packProp.initializer) : undefined
    if (!packObj || !ts.isObjectLiteralExpression(packObj)) {
      errors.push(
        `pack-target-parity: ${viteRel} public browser package must define pack.target matching BROWSER_TARGET`
      )
      continue
    }
    const targetProp = getObjectProperty(packObj, 'target')
    const validTarget =
      targetProp && ts.isPropertyAssignment(targetProp) && isMatchingBrowserTargetExpr(targetProp.initializer)
    if (!validTarget) {
      errors.push(
        `pack-target-parity: ${viteRel} pack.target must use BROWSER_TARGET or match ${JSON.stringify(BROWSER_TARGET)}`
      )
    }
  }
  return errors
}

function hasBrowserEnabledTrue(node) {
  let found = false
  function visit(n) {
    if (found) return
    if (ts.isPropertyAssignment(n) && getPropertyNameText(n.name) === 'browser') {
      const init = unwrapExpression(n.initializer)
      if (init && ts.isObjectLiteralExpression(init)) {
        const enabledProp = getObjectProperty(init, 'enabled')
        if (
          enabledProp &&
          ts.isPropertyAssignment(enabledProp) &&
          unwrapExpression(enabledProp.initializer)?.kind === ts.SyntaxKind.TrueKeyword
        ) {
          found = true
          return
        }
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

function isBaseTestConfigCall(expr) {
  const unwrapped = unwrapExpression(expr)
  return (
    Boolean(unwrapped) &&
    ts.isCallExpression(unwrapped) &&
    ts.isIdentifier(unwrapped.expression) &&
    unwrapped.expression.text === 'baseTestConfig'
  )
}

function envObjectPreservesCI(envObj) {
  let hasCI = false
  for (const prop of envObj.properties) {
    if (ts.isSpreadAssignment(prop)) {
      const spreadExpr = unwrapExpression(prop.expression)
      if (
        spreadExpr &&
        ts.isPropertyAccessExpression(spreadExpr) &&
        spreadExpr.name.text === 'env' &&
        isBaseTestConfigCall(spreadExpr.expression)
      ) {
        hasCI = true
      }
    } else if (ts.isShorthandPropertyAssignment(prop) && getPropertyNameText(prop.name) === 'CI') {
      hasCI = true
    } else if (ts.isPropertyAssignment(prop) && getPropertyNameText(prop.name) === 'CI') {
      const init = unwrapExpression(prop.initializer)
      const isExplicitUndefined =
        !init || init.kind === ts.SyntaxKind.UndefinedKeyword || (ts.isIdentifier(init) && init.text === 'undefined')
      hasCI = !isExplicitUndefined
    }
  }
  return hasCI
}

function collectTestPortsCalls(node) {
  const calls = []
  function visit(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'testPorts') {
      calls.push(n)
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return calls
}

function checkVitestBrowserConfigs(root) {
  const errors = []
  for (const rel of walkFiles(root, root)) {
    if (rel !== 'vite.config.ts' && !rel.endsWith('/vite.config.ts')) continue
    const abs = path.join(root, rel)
    const source = fs.readFileSync(abs, 'utf8')
    const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true)
    const configObj = extractConfigObjectLiteral(sf)
    if (!configObj) continue

    const testProp = getObjectProperty(configObj, 'test')
    const testObj = testProp && ts.isPropertyAssignment(testProp) ? unwrapExpression(testProp.initializer) : undefined
    if (!testObj || !ts.isObjectLiteralExpression(testObj)) continue
    if (!hasBrowserEnabledTrue(testObj)) continue

    // 1. Multi-project configs with browser tests must pass explicit testName to every testPorts(...) call
    const projectsProp = getObjectProperty(testObj, 'projects')
    const projectsArr =
      projectsProp && ts.isPropertyAssignment(projectsProp) ? unwrapExpression(projectsProp.initializer) : undefined
    if (projectsArr && ts.isArrayLiteralExpression(projectsArr) && projectsArr.elements.length >= 2) {
      const calls = collectTestPortsCalls(configObj)
      for (const call of calls) {
        const arg0 = call.arguments[0] ? unwrapExpression(call.arguments[0]) : undefined
        const testNameProp =
          arg0 && ts.isObjectLiteralExpression(arg0) ? getObjectProperty(arg0, 'testName') : undefined
        const testNameInit =
          testNameProp && ts.isPropertyAssignment(testNameProp) ? unwrapExpression(testNameProp.initializer) : undefined
        const isInvalidTestName =
          testNameProp &&
          ts.isPropertyAssignment(testNameProp) &&
          (!testNameInit ||
            testNameInit.kind === ts.SyntaxKind.UndefinedKeyword ||
            (ts.isIdentifier(testNameInit) && testNameInit.text === 'undefined') ||
            (ts.isStringLiteral(testNameInit) && testNameInit.text === ''))
        const hasTestName = Boolean(testNameProp) && !isInvalidTestName
        if (!hasTestName) {
          errors.push(`vitest-browser-guard: ${rel} testPorts() in multi-project config must explicitly pass testName`)
        }
      }
    }

    // 2. test config must preserve attachmentsDir: '.vitest-attachments' and env.CI
    let hasAttachmentsDir = false
    let hasEnvCI = false
    for (const prop of testObj.properties) {
      if (ts.isSpreadAssignment(prop) && isBaseTestConfigCall(prop.expression)) {
        hasAttachmentsDir = true
        hasEnvCI = true
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = getPropertyNameText(prop.name)
        if (key === 'attachmentsDir') hasAttachmentsDir = false
        else if (key === 'env') hasEnvCI = false
      } else if (ts.isPropertyAssignment(prop)) {
        const key = getPropertyNameText(prop.name)
        const init = unwrapExpression(prop.initializer)
        if (key === 'attachmentsDir') {
          hasAttachmentsDir = Boolean(init && ts.isStringLiteral(init) && init.text === ATTACHMENTS_DIR)
        } else if (key === 'env') {
          hasEnvCI = Boolean(init && ts.isObjectLiteralExpression(init) && envObjectPreservesCI(init))
        }
      }
    }

    if (!hasAttachmentsDir) {
      errors.push(
        `vitest-browser-guard: ${rel} browser test config must set attachmentsDir to "${ATTACHMENTS_DIR}" (via ...baseTestConfig() or explicit property)`
      )
    }
    if (!hasEnvCI) {
      errors.push(
        `vitest-browser-guard: ${rel} browser test config must preserve test.env.CI (via ...baseTestConfig() or explicit env.CI)`
      )
    }
  }
  return errors
}

function collectTopLevelConstBindings(sourceFile) {
  const bindings = new Map()
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    if (!(stmt.declarationList.flags & ts.NodeFlags.Const)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        bindings.set(decl.name.text, decl.initializer)
      }
    }
  }
  return bindings
}

function isProcessEnvTurboHashAccess(expr) {
  const unwrapped = unwrapExpression(expr)
  if (!unwrapped) return false
  if (
    ts.isCallExpression(unwrapped) &&
    ts.isPropertyAccessExpression(unwrapped.expression) &&
    unwrapped.expression.name.text === 'trim' &&
    unwrapped.arguments.length === 0
  ) {
    return isProcessEnvTurboHashAccess(unwrapped.expression.expression)
  }
  if (ts.isPropertyAccessExpression(unwrapped) && unwrapped.name.text === 'TURBO_HASH') {
    const envExpr = unwrapExpression(unwrapped.expression)
    return Boolean(
      envExpr &&
      ts.isPropertyAccessExpression(envExpr) &&
      envExpr.name.text === 'env' &&
      ts.isIdentifier(unwrapExpression(envExpr.expression)) &&
      unwrapExpression(envExpr.expression).text === 'process'
    )
  }
  if (
    ts.isElementAccessExpression(unwrapped) &&
    unwrapped.argumentExpression &&
    ts.isStringLiteral(unwrapExpression(unwrapped.argumentExpression)) &&
    unwrapExpression(unwrapped.argumentExpression).text === 'TURBO_HASH'
  ) {
    const envExpr = unwrapExpression(unwrapped.expression)
    return Boolean(
      envExpr &&
      ts.isPropertyAccessExpression(envExpr) &&
      envExpr.name.text === 'env' &&
      ts.isIdentifier(unwrapExpression(envExpr.expression)) &&
      unwrapExpression(envExpr.expression).text === 'process'
    )
  }
  return false
}

function isPositiveTurboHashCondition(expr, bindings, seen = new Set()) {
  const unwrapped = unwrapExpression(expr)
  if (!unwrapped) return false
  if (isProcessEnvTurboHashAccess(unwrapped)) return true
  if (ts.isIdentifier(unwrapped)) {
    if (seen.has(unwrapped.text)) return false
    const bound = bindings.get(unwrapped.text)
    if (!bound) return false
    const nextSeen = new Set(seen)
    nextSeen.add(unwrapped.text)
    return isPositiveTurboHashCondition(bound, bindings, nextSeen)
  }
  if (
    ts.isCallExpression(unwrapped) &&
    ts.isIdentifier(unwrapped.expression) &&
    unwrapped.expression.text === 'Boolean' &&
    unwrapped.arguments.length === 1
  ) {
    return isPositiveTurboHashCondition(unwrapped.arguments[0], bindings, seen)
  }
  if (ts.isPrefixUnaryExpression(unwrapped) && unwrapped.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = unwrapExpression(unwrapped.operand)
    if (inner && ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.ExclamationToken) {
      return isPositiveTurboHashCondition(inner.operand, bindings, seen)
    }
    return false
  }
  return false
}

function parseValidMaxWorkers(expr) {
  const unwrapped = unwrapExpression(expr)
  if (!unwrapped || !ts.isNumericLiteral(unwrapped)) return null
  const value = Number(unwrapped.text)
  if (!Number.isInteger(value) || value < 1 || value > MAX_TURBO_WORKERS) return null
  return value
}

function inspectObjectMaxWorkers(obj, errors, configRel) {
  let hasValid = false
  for (const prop of obj.properties) {
    if (ts.isShorthandPropertyAssignment(prop) && getPropertyNameText(prop.name) === 'maxWorkers') {
      errors.push(
        `vitest-turbo-max-workers: ${configRel} test.maxWorkers must be an integer literal between 1 and ${MAX_TURBO_WORKERS} (mirror packages/monorepo-kit/src/vite/defaults.ts)`
      )
    } else if (ts.isPropertyAssignment(prop) && getPropertyNameText(prop.name) === 'maxWorkers') {
      if (parseValidMaxWorkers(prop.initializer) === null) {
        errors.push(
          `vitest-turbo-max-workers: ${configRel} test.maxWorkers must be an integer literal between 1 and ${MAX_TURBO_WORKERS} (mirror packages/monorepo-kit/src/vite/defaults.ts)`
        )
      } else {
        hasValid = true
      }
    }
  }
  return hasValid
}

function checkVitestTurboMaxWorkers(root) {
  const errors = []
  for (const rel of walkFiles(root, root)) {
    if (rel === 'package.json' || !rel.endsWith('/package.json')) continue
    const pkg = readJson(path.join(root, rel))
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
    const rawTest = typeof scripts.test === 'string' ? scripts.test : ''
    if (!rawTest) continue
    const effective = expandPnpmRun(rawTest, scripts, new Set(['test']))
    const runsVpTest = splitCommandSegments(effective).some(seg => /^vp\s+test(?:\s|$)/.test(seg))
    if (!runsVpTest) continue

    const dirRel = path.posix.dirname(rel)
    const configFile = VITEST_CONFIG_CANDIDATES.find(name => fs.existsSync(path.join(root, dirRel, name)))
    if (!configFile) {
      errors.push(
        `vitest-turbo-max-workers: ${dirRel} runs "vp test" without a vite/vitest config file capping maxWorkers under TURBO_HASH (see packages/monorepo-kit/src/vite/defaults.ts)`
      )
      continue
    }

    const configRel = `${dirRel}/${configFile}`
    const configAbs = path.join(root, configRel)
    const source = fs.readFileSync(configAbs, 'utf8')
    const sf = ts.createSourceFile(configAbs, source, ts.ScriptTarget.Latest, true)
    const configObj = extractConfigObjectLiteral(sf)
    const testProp = configObj ? getObjectProperty(configObj, 'test') : undefined
    const testObj = testProp && ts.isPropertyAssignment(testProp) ? unwrapExpression(testProp.initializer) : undefined
    if (!testObj || !ts.isObjectLiteralExpression(testObj)) {
      errors.push(
        `vitest-turbo-max-workers: ${configRel} must define a test config capping maxWorkers <= ${MAX_TURBO_WORKERS} under TURBO_HASH (see packages/monorepo-kit/src/vite/defaults.ts)`
      )
      continue
    }

    const bindings = collectTopLevelConstBindings(sf)
    let hasControlledConcurrency = inspectObjectMaxWorkers(testObj, errors, configRel)

    for (const prop of testObj.properties) {
      if (ts.isSpreadAssignment(prop)) {
        const spreadExpr = unwrapExpression(prop.expression)
        if (!spreadExpr) continue
        if (isBaseTestConfigCall(spreadExpr)) {
          hasControlledConcurrency = true
        } else if (ts.isConditionalExpression(spreadExpr)) {
          const whenTrue = unwrapExpression(spreadExpr.whenTrue)
          const whenFalse = unwrapExpression(spreadExpr.whenFalse)
          const trueValid =
            whenTrue && ts.isObjectLiteralExpression(whenTrue)
              ? inspectObjectMaxWorkers(whenTrue, errors, configRel)
              : false
          if (whenFalse && ts.isObjectLiteralExpression(whenFalse)) {
            inspectObjectMaxWorkers(whenFalse, errors, configRel)
          }
          if (isPositiveTurboHashCondition(spreadExpr.condition, bindings) && trueValid) {
            hasControlledConcurrency = true
          }
        }
      } else if (
        ts.isPropertyAssignment(prop) &&
        getPropertyNameText(prop.name) === 'fileParallelism' &&
        unwrapExpression(prop.initializer)?.kind === ts.SyntaxKind.FalseKeyword
      ) {
        hasControlledConcurrency = true
      }
    }

    if (!hasControlledConcurrency) {
      errors.push(
        `vitest-turbo-max-workers: ${configRel} must cap Vitest workers under TURBO_HASH (via ...baseTestConfig(), fileParallelism: false, or ...(isTurbo ? { maxWorkers: ${MAX_TURBO_WORKERS} } : {}); see packages/monorepo-kit/src/vite/defaults.ts)`
      )
    }
  }
  return errors
}

function checkGoTestTurboConcurrency(root) {
  const errors = []
  const expectedWrapperAbs = path.resolve(root, GO_TEST_WRAPPER_REL)

  for (const rel of walkFiles(root, root)) {
    if (rel === 'package.json' || !rel.endsWith('/package.json')) continue
    const pkg = readJson(path.join(root, rel))
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
    const rawTest = typeof scripts.test === 'string' ? scripts.test : ''
    if (!rawTest) continue

    const effective = expandPnpmRun(rawTest, scripts, new Set(['test']))
    const segments = splitCommandSegments(effective)
    const dirRel = path.posix.dirname(rel)
    const pkgDirAbs = path.join(root, dirRel)

    if (segments.some(seg => DIRECT_GO_TEST_RE.test(seg))) {
      errors.push(
        `go-test-turbo-concurrency: ${rel} scripts.test must invoke "${GO_TEST_WRAPPER_REL}" instead of calling "go test" directly (uncapped go test saturates CPUs under parallel Turbo runs)`
      )
      continue
    }

    const wrapperMatches = segments.map(seg => seg.match(GO_TEST_WRAPPER_RE)).filter(Boolean)
    if (wrapperMatches.length === 0) continue

    let wrapperPathValid = true
    for (const match of wrapperMatches) {
      const wrapperArg = match[1] ?? match[2] ?? ''
      const resolved = path.resolve(pkgDirAbs, wrapperArg)
      if (resolved !== expectedWrapperAbs) {
        wrapperPathValid = false
        errors.push(
          `go-test-turbo-concurrency: ${rel} scripts.test wrapper path "${wrapperArg}" must resolve to ${GO_TEST_WRAPPER_REL}`
        )
      }
    }
    if (!wrapperPathValid) continue

    const turboRel = `${dirRel}/turbo.json`
    const turboAbs = path.join(root, turboRel)
    if (!fs.existsSync(turboAbs)) {
      errors.push(
        `go-test-turbo-concurrency: ${turboRel} is required for Go test packages and must declare "$TURBO_DEFAULT$" and "${GO_TEST_WRAPPER_TURBO_INPUT}" in tasks.test.inputs`
      )
      continue
    }

    const turboConfig = readJson(turboAbs)
    const inputs = turboConfig?.tasks?.test?.inputs
    const hasDefault = Array.isArray(inputs) && inputs.includes('$TURBO_DEFAULT$')
    const hasWrapperInput = Array.isArray(inputs) && inputs.includes(GO_TEST_WRAPPER_TURBO_INPUT)
    if (!hasDefault || !hasWrapperInput) {
      errors.push(
        `go-test-turbo-concurrency: ${turboRel} tasks.test.inputs must include both "$TURBO_DEFAULT$" and "${GO_TEST_WRAPPER_TURBO_INPUT}"`
      )
    }
  }
  return errors
}

/**
 * 校验工具链配置不变量：禁止 turbo watch、Vue 应用在 vp build 前执行 vue-tsc、vite.config.ts 不忽略 .vue、
 * type-fixtures tsconfig 保持 types: [] 及接线完整、browserslist/pack.target 对齐、浏览器 Vitest 端口与证据配置不变量、
 * 所有运行 vp test 的 workspace 包在 TURBO_HASH 下受 maxWorkers <= 2 或 fileParallelism: false 约束、
 * 以及所有运行 Go 测试的 workspace 包必须经 scripts/lib/run-go-test.mjs 限流并声明对应 turbo.json inputs。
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
          ...checkTypeFixturesTsconfig(ctx.root, typeFixtureApps),
          ...checkBrowserslistAndPackTarget(ctx.root),
          ...checkVitestBrowserConfigs(ctx.root),
          ...checkVitestTurboMaxWorkers(ctx.root),
          ...checkGoTestTurboConcurrency(ctx.root)
        ]
        return errors.length > 0 ? { ok: false, error: errors.join('\n') } : { ok: true }
      }
    })
  }
}

export const toolchainGuards = defineToolchainGuards()
