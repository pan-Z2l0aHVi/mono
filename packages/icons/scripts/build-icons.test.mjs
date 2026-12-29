import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { build } from 'vite'

const repoPkgRoot = path.resolve(import.meta.dirname, '..')
const scriptSource = path.join(import.meta.dirname, 'build-icons.ts')

function makeFixture() {
  const fixture = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-icons-build-')))
  const scriptDir = path.join(fixture, 'scripts')
  fs.mkdirSync(scriptDir, { recursive: true })
  const script = path.join(scriptDir, 'build-icons.ts')
  fs.copyFileSync(scriptSource, script)

  const writePackageJson = pkg => {
    fs.writeFileSync(path.join(fixture, 'package.json'), JSON.stringify(pkg, null, 2))
  }

  const writeIconSet = (name, data) => {
    const dir = path.join(fixture, 'node_modules/@iconify-json', name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'icons.json'), JSON.stringify(data))
  }

  const run = (envOverrides = {}) =>
    execFileSync(process.execPath, ['--experimental-strip-types', script], {
      cwd: fixture,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, ...envOverrides }
    })

  const runExpectingFailure = () => {
    try {
      run()
    } catch (error) {
      return error
    }
    assert.fail('expected build-icons to fail')
  }

  return { fixture, writePackageJson, writeIconSet, run, runExpectingFailure }
}

// 1. 完整正向 + 边界契约：默认尺寸、16×16 兜底、多级 alias 逐跳继承、变换跳过不占位、同集冲突优先级
{
  const { fixture, writePackageJson, writeIconSet, run } = makeFixture()
  try {
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: {
        '@iconify-json/alpha': '1.0.0',
        '@iconify-json/bare': '1.0.0'
      }
    })

    writeIconSet('alpha', {
      width: 24,
      height: 24,
      icons: {
        home: { body: '<path d="M0 0h24v24H0z"/>' },
        sized: { body: '<path d="M0 0h32v20H0z"/>', width: 32, height: 20, left: 2, top: 1 },
        // 同集同类冲突：arrow-0-1 与 arrow-01 均映射为 alphaArrow01，按 code-unit 字典序 '-' (45) < '0' (48)，取 arrow-0-1
        'arrow-0-1': { body: '<path d="winner"/>' },
        'arrow-01': { body: '<path d="loser"/>' },
        // 同集 icon vs alias 冲突：icon 优先于 alias
        'box-1': { body: '<path d="icon-wins"/>' }
      },
      aliases: {
        // 多级 alias 逐跳继承（grandchild > child > base > root）
        'sized-child': { parent: 'sized', width: 28, rotate: 0, hFlip: false, vFlip: false },
        'sized-grandchild': { parent: 'sized-child', top: 4 },
        // 中间跳含变换：整条链跳过
        'turned-mid': { parent: 'home', rotate: 1 },
        'turned-leaf': { parent: 'turned-mid' },
        // 带变换的 alias 排在合法 alias 之前，验证跳过发生在占用去重名之前，不得屏蔽后者的导出
        'flip-0-1': { parent: 'home', hFlip: true },
        'flip-01': { parent: 'home' },
        // 与 icon 'box-1' 同 camelName，应被 icon 覆盖
        box1: { parent: 'home' }
      }
    })

    const batchIcons = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [`i${i}`, { body: `<path d="M${i} 0h1v1z"/>` }])
    )
    writeIconSet('bare', {
      icons: {
        dot: { body: '<circle cx="8" cy="8" r="8"/>' },
        ...batchIcons
      }
    })

    const output = run()
    assert.match(output, /Built 59 icons across 2 sets/)
    assert.match(output, /deduped 2 same-set collisions/)
    assert.match(output, /skipped 3 transformed aliases/)

    const alphaMod = await import(pathToFileURL(path.join(fixture, 'dist/sets/alpha.js')).href)
    const bareMod = await import(pathToFileURL(path.join(fixture, 'dist/sets/bare.js')).href)
    const rootMod = await import(pathToFileURL(path.join(fixture, 'dist/index.js')).href)

    assert.deepEqual(alphaMod.alphaHome, { body: '<path d="M0 0h24v24H0z"/>', width: 24, height: 24 })
    assert.deepEqual(alphaMod.alphaSizedGrandchild, {
      body: '<path d="M0 0h32v20H0z"/>',
      width: 28,
      height: 20,
      left: 2,
      top: 4
    })
    assert.deepEqual(alphaMod.alphaArrow01, { body: '<path d="winner"/>', width: 24, height: 24 })
    assert.deepEqual(alphaMod.alphaBox1, { body: '<path d="icon-wins"/>', width: 24, height: 24 })
    assert.deepEqual(alphaMod.alphaFlip01, { body: '<path d="M0 0h24v24H0z"/>', width: 24, height: 24 })
    assert.equal('alphaTurnedMid' in alphaMod, false)
    assert.equal('alphaTurnedLeaf' in alphaMod, false)
    assert.deepEqual(bareMod.bareDot, { body: '<circle cx="8" cy="8" r="8"/>', width: 16, height: 16 })
    assert.deepEqual(rootMod.bareDot, bareMod.bareDot)
    assert.deepEqual(rootMod.alphaHome, alphaMod.alphaHome)

    const alphaDts = fs.readFileSync(path.join(fixture, 'dist/sets/alpha.d.ts'), 'utf8')
    assert.match(alphaDts, /^import type \{ IconifyIcon as I \} from '@iconify\/types'/m)
    assert.match(alphaDts, /^export declare const .*\balphaHome: I\b/m)
    assert.match(alphaDts, /^export declare const .*\balphaSizedGrandchild: I\b/m)
    assert.match(alphaDts, /^export declare const .*\balphaFlip01: I\b/m)
    assert.doesNotMatch(alphaDts, /\balphaTurnedMid\b/)
    const rootDts = fs.readFileSync(path.join(fixture, 'dist/index.d.ts'), 'utf8')
    assert.match(rootDts, /export \* from '\.\/sets\/alpha\.js'/)
    assert.match(rootDts, /export \* from '\.\/sets\/bare\.js'/)

    // 验证 DTS_EXPORTS_PER_LINE (50) 分批换行：bare 含 52 条导出（50 + 2），无尾逗号或空声明
    const bareDtsLines = fs
      .readFileSync(path.join(fixture, 'dist/sets/bare.d.ts'), 'utf8')
      .trim()
      .split('\n')
      .filter(line => line.startsWith('export declare const '))
    assert.equal(bareDtsLines.length, 2)
    assert.equal(bareDtsLines[0].split(', ').length, 50)
    assert.equal(bareDtsLines[1].split(', ').length, 2)
    assert.doesNotMatch(bareDtsLines.join('\n'), /,\s*$|const\s*$/)

    // 验证合并声明 .d.ts 可被仓根 TypeScript 严格校验解析（经 JS 入口执行兼容 Windows）
    const requireFromHere = createRequire(import.meta.url)
    const tscEntry = requireFromHere.resolve('typescript/bin/tsc')
    const typesPkgDir = path.join(fixture, 'node_modules/@iconify/types')
    fs.mkdirSync(typesPkgDir, { recursive: true })
    fs.writeFileSync(
      path.join(typesPkgDir, 'package.json'),
      JSON.stringify({ name: '@iconify/types', version: '2.0.0', types: 'index.d.ts' })
    )
    fs.writeFileSync(
      path.join(typesPkgDir, 'index.d.ts'),
      'export interface IconifyIcon { body: string; left?: number; top?: number; width?: number; height?: number }\n'
    )
    fs.writeFileSync(
      path.join(fixture, 'consumer.ts'),
      "import { alphaHome, bareDot, bareI50 } from './dist/index.js'\nimport { alphaSizedGrandchild } from './dist/sets/alpha.js'\nexport const ok: [string, number, number, string] = [alphaHome.body, alphaSizedGrandchild.width ?? 0, bareDot.height ?? 0, bareI50.body]\n"
    )
    fs.writeFileSync(
      path.join(fixture, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          noEmit: true,
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          target: 'ES2022',
          skipLibCheck: true
        },
        include: ['consumer.ts']
      })
    )
    execFileSync(process.execPath, [tscEntry, '--noEmit', '-p', path.join(fixture, 'tsconfig.json')], {
      cwd: fixture,
      encoding: 'utf8',
      stdio: 'pipe'
    })
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true })
  }
}

// 2. 失败路径与现有 dist 保护：循环 alias、悬空 parent、跨集冲突、非法标识符、依赖错位
{
  const { fixture, writePackageJson, writeIconSet, run, runExpectingFailure } = makeFixture()
  try {
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: { '@iconify-json/a': '1.0.0' }
    })
    writeIconSet('a', { icons: { ok: { body: '<path d="ok"/>' } }, width: 24, height: 24 })
    run()
    const baseline = fs.readFileSync(path.join(fixture, 'dist/sets/a.js'), 'utf8')

    // 验证重编保留 dist/vite/index.js；CI=true 时过滤掉 *.map，且无 .dist-* 临时目录残留
    const distViteDir = path.join(fixture, 'dist/vite')
    fs.mkdirSync(distViteDir, { recursive: true })
    fs.writeFileSync(path.join(distViteDir, 'index.js'), 'export const preserved = true\n')
    fs.writeFileSync(path.join(distViteDir, 'index.js.map'), '{"version":3}\n')

    run({ CI: '' })
    assert.equal(fs.readFileSync(path.join(distViteDir, 'index.js'), 'utf8'), 'export const preserved = true\n')
    assert.equal(fs.existsSync(path.join(distViteDir, 'index.js.map')), true)
    assert.deepEqual(
      fs.readdirSync(fixture).filter(name => name.startsWith('.dist-')),
      []
    )

    run({ CI: 'true' })
    assert.equal(fs.readFileSync(path.join(distViteDir, 'index.js'), 'utf8'), 'export const preserved = true\n')
    assert.equal(fs.existsSync(path.join(distViteDir, 'index.js.map')), false)
    assert.deepEqual(
      fs.readdirSync(fixture).filter(name => name.startsWith('.dist-')),
      []
    )

    // 循环 alias（即便带 transform 也必须先检出环）
    writeIconSet('a', {
      icons: {},
      aliases: { x: { parent: 'y', rotate: 1 }, y: { parent: 'x' } },
      width: 24,
      height: 24
    })
    assert.match(runExpectingFailure().stderr, /creates a parent cycle/)
    assert.equal(fs.readFileSync(path.join(fixture, 'dist/sets/a.js'), 'utf8'), baseline)
    assert.deepEqual(
      fs.readdirSync(fixture).filter(name => name.startsWith('.dist-')),
      []
    )

    // 悬空 parent
    writeIconSet('a', { icons: {}, aliases: { x: { parent: 'missing' } }, width: 24, height: 24 })
    assert.match(runExpectingFailure().stderr, /references missing parent/)

    // 原型链属性名不得被当成真实 icon（Object.hasOwn 保护）
    writeIconSet('a', { icons: {}, aliases: { x: { parent: 'toString' } }, width: 24, height: 24 })
    assert.match(runExpectingFailure().stderr, /references missing parent/)

    // 非法 JS 标识符
    writeIconSet('a', { icons: { 'bad.name': { body: '<path/>' } }, width: 24, height: 24 })
    assert.match(runExpectingFailure().stderr, /Invalid JS export identifier/)

    // 跨集冲突：a-b + c => aBC vs a + b-c => aBC
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: { '@iconify-json/a-b': '1.0.0', '@iconify-json/a': '1.0.0' }
    })
    writeIconSet('a-b', { icons: { c: { body: '<path d="1"/>' } } })
    writeIconSet('a', { icons: { 'b-c': { body: '<path d="2"/>' } } })
    assert.match(runExpectingFailure().stderr, /Cross-set export name collision/)

    // @iconify-json/* 误声明在 dependencies
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0', '@iconify-json/a': '1.0.0' },
      devDependencies: {}
    })
    assert.match(runExpectingFailure().stderr, /must only be declared in devDependencies/)

    // 缺少 @iconify/types
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: {},
      devDependencies: { '@iconify-json/a': '1.0.0' }
    })
    assert.match(runExpectingFailure().stderr, /must declare "@iconify\/types" in dependencies/)
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true })
  }
}

// 3. 真实仓库契约 + 隔离临时目录构建全量图标集 + Vite/Rolldown Tree-Shaking 端到端断言
{
  const pkg = JSON.parse(fs.readFileSync(path.join(repoPkgRoot, 'package.json'), 'utf8'))
  assert.ok(pkg.dependencies && Object.hasOwn(pkg.dependencies, '@iconify/types'))
  assert.equal(pkg.sideEffects, false)
  assert.equal(fs.existsSync(path.join(repoPkgRoot, 'icons.used.json')), false)
  const srcDir = path.join(repoPkgRoot, 'src')
  assert.deepEqual(fs.existsSync(srcDir) ? fs.readdirSync(srcDir) : [], ['vite'])

  const iconPrefix = '@iconify-json/'
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const misplaced = Object.keys(pkg[field] ?? {}).filter(name => name.startsWith(iconPrefix))
    assert.deepEqual(misplaced, [], `@iconify-json/* must only be in devDependencies, found in ${field}`)
  }

  const declaredSets = Object.keys(pkg.devDependencies ?? {})
    .filter(name => name.startsWith(iconPrefix))
    .map(name => name.slice(iconPrefix.length))
  assert.ok(declaredSets.length > 0)

  // 在隔离临时目录复制真实 package.json 与构建脚本并链接 node_modules，
  // 自包含执行 build-icons.ts，不依赖未声明构建顺序的工作区 packages/icons/dist。
  const isolatedPkgDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-icons-real-build-')))
  const consumerDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-icons-treeshake-')))
  try {
    fs.mkdirSync(path.join(isolatedPkgDir, 'scripts'), { recursive: true })
    fs.copyFileSync(path.join(repoPkgRoot, 'package.json'), path.join(isolatedPkgDir, 'package.json'))
    const isolatedScript = path.join(isolatedPkgDir, 'scripts', 'build-icons.ts')
    fs.copyFileSync(scriptSource, isolatedScript)
    fs.symlinkSync(
      path.join(repoPkgRoot, 'node_modules'),
      path.join(isolatedPkgDir, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )

    const buildOutput = execFileSync(process.execPath, ['--experimental-strip-types', isolatedScript], {
      cwd: isolatedPkgDir,
      encoding: 'utf8',
      stdio: 'pipe'
    })
    assert.match(buildOutput, new RegExp(`across ${declaredSets.length} sets`))

    assert.equal(fs.existsSync(path.join(isolatedPkgDir, 'dist/index.js')), true)
    assert.equal(fs.existsSync(path.join(isolatedPkgDir, 'dist/index.d.ts')), true)
    for (const set of declaredSets) {
      assert.equal(fs.existsSync(path.join(isolatedPkgDir, `dist/sets/${set}.js`)), true)
      assert.equal(fs.existsSync(path.join(isolatedPkgDir, `dist/sets/${set}.d.ts`)), true)
    }

    // 验证真实消费方从根入口与子路径打包均可被 Rolldown 彻底 tree-shake
    fs.writeFileSync(
      path.join(consumerDir, 'root-entry.ts'),
      `import { lucideSearch, mdiTagSearchOutline } from ${JSON.stringify(path.join(isolatedPkgDir, 'dist/index.js'))}\nexport const icons = [lucideSearch, mdiTagSearchOutline]\n`
    )
    fs.writeFileSync(
      path.join(consumerDir, 'subpath-entry.ts'),
      `import { lucideSearch } from ${JSON.stringify(path.join(isolatedPkgDir, 'dist/sets/lucide.js'))}\nexport const icon = lucideSearch\n`
    )

    await build({
      root: consumerDir,
      configFile: false,
      logLevel: 'silent',
      build: {
        lib: { entry: path.join(consumerDir, 'root-entry.ts'), formats: ['es'], fileName: () => 'root-bundle.js' },
        outDir: path.join(consumerDir, 'out-root'),
        minify: true
      }
    })
    const rootBundle = fs.readFileSync(path.join(consumerDir, 'out-root/root-bundle.js'), 'utf8')
    assert.ok(rootBundle.length < 4096, `expected tree-shaken root bundle < 4 KiB, got ${rootBundle.length} bytes`)
    assert.match(rootBundle, /m21 21l-4\.34-4\.34/)

    await build({
      root: consumerDir,
      configFile: false,
      logLevel: 'silent',
      build: {
        lib: {
          entry: path.join(consumerDir, 'subpath-entry.ts'),
          formats: ['es'],
          fileName: () => 'subpath-bundle.js'
        },
        outDir: path.join(consumerDir, 'out-subpath'),
        minify: true
      }
    })
    const subpathBundle = fs.readFileSync(path.join(consumerDir, 'out-subpath/subpath-bundle.js'), 'utf8')
    assert.ok(
      subpathBundle.length < 2048,
      `expected tree-shaken subpath bundle < 2 KiB, got ${subpathBundle.length} bytes`
    )
    assert.match(subpathBundle, /m21 21l-4\.34-4\.34/)
  } finally {
    fs.rmSync(isolatedPkgDir, { recursive: true, force: true })
    fs.rmSync(consumerDir, { recursive: true, force: true })
  }
}

// 4. watchIcons 自动刷新：图标内容变更、package.json 新增图标集、非法 JSON 错误恢复
{
  const { watchIcons } = await import(pathToFileURL(scriptSource).href)
  const { fixture, writePackageJson, writeIconSet } = makeFixture()

  const waitFor = async (predicate, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    assert.fail('timed out waiting for watchIcons rebuild')
  }

  let watcher
  try {
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: { '@iconify-json/alpha': '1.0.0' }
    })
    writeIconSet('alpha', { width: 24, height: 24, icons: { home: { body: '<path d="v1"/>' } } })

    const builds = []
    const errors = []
    watcher = watchIcons(fixture, {
      debounceMs: 30,
      onBuild(result) {
        builds.push(result)
      },
      onError(error) {
        errors.push(error)
      }
    })

    assert.equal(builds.length, 1)
    assert.equal(builds[0].setCount, 1)
    assert.match(fs.readFileSync(path.join(fixture, 'dist/sets/alpha.js'), 'utf8'), /v1/)

    // 修改已有图标集内容应自动触发重建
    writeIconSet('alpha', { width: 24, height: 24, icons: { home: { body: '<path d="v2"/>' } } })
    await waitFor(() => builds.length >= 2)
    assert.match(fs.readFileSync(path.join(fixture, 'dist/sets/alpha.js'), 'utf8'), /v2/)

    // 新增图标集到 package.json 应自动输出新子路径并刷新根入口
    const buildsBeforeAdd = builds.length
    writeIconSet('beta', { width: 16, height: 16, icons: { star: { body: '<circle r="4"/>' } } })
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: { '@iconify-json/alpha': '1.0.0', '@iconify-json/beta': '1.0.0' }
    })
    await waitFor(() => builds.length > buildsBeforeAdd && fs.existsSync(path.join(fixture, 'dist/sets/beta.js')))
    assert.match(fs.readFileSync(path.join(fixture, 'dist/index.js'), 'utf8'), /sets\/beta\.js/)

    // 临时写入损坏 JSON 不应崩溃，修复后可继续自动重建
    const errorsBeforeBroken = errors.length
    fs.writeFileSync(path.join(fixture, 'package.json'), '{ invalid json')
    await waitFor(() => errors.length > errorsBeforeBroken)

    const buildsBeforeRecover = builds.length
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: { '@iconify-json/alpha': '1.0.0', '@iconify-json/beta': '1.0.0' }
    })
    await waitFor(() => builds.length > buildsBeforeRecover)

    // 先在 package.json 声明新图标集（尚未安装导致构建报错），再落地 node_modules/@iconify-json/gamma 后应自动恢复
    const errorsBeforeInstall = errors.length
    writePackageJson({
      name: '@test/icons',
      type: 'module',
      dependencies: { '@iconify/types': '^2.0.0' },
      devDependencies: {
        '@iconify-json/alpha': '1.0.0',
        '@iconify-json/beta': '1.0.0',
        '@iconify-json/gamma': '1.0.0'
      }
    })
    await waitFor(() => errors.length > errorsBeforeInstall)

    const buildsBeforeInstall = builds.length
    writeIconSet('gamma', { width: 20, height: 20, icons: { spark: { body: '<path d="v3"/>' } } })
    await waitFor(() => builds.length > buildsBeforeInstall && fs.existsSync(path.join(fixture, 'dist/sets/gamma.js')))
    assert.match(fs.readFileSync(path.join(fixture, 'dist/index.js'), 'utf8'), /sets\/gamma\.js/)
  } finally {
    watcher?.close()
    fs.rmSync(fixture, { recursive: true, force: true })
  }
}

console.log('packages/icons/scripts/build-icons.test.mjs: all assertions passed')
