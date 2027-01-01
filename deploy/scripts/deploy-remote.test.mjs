// Behavior tests for deploy/scripts/deploy-remote.sh. Every phase runs through
// `bash -s` with the script on stdin — the exact transport the SSH session
// uses — against stub docker binaries and real local HTTP health servers.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createHealthServers, readEnvValue, runScriptWithStdin, writeDeployStubs } from './deploy-test-stubs.mjs'

const RELATIVE = 'deploy/scripts/deploy-remote.test.mjs'
const repoRoot = path.resolve(import.meta.dirname, '../..')
const script = path.join(repoRoot, 'deploy', 'scripts', 'deploy-remote.sh')
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-deploy-remote-'))
const userEnvKey = 'USER_SERVER_IMAGE_TAG'
const analyticsEnvKey = 'ANALYTICS_SERVER_IMAGE_TAG'
const imagePrefix = 'ghcr.io/pan-z2l0ahvi/mono'
const deadPid = '2147483647'

function findTool(name) {
  for (const entry of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(entry, name)
    if (entry && fs.existsSync(candidate)) return candidate
  }
  throw new Error(`tool not found on PATH: ${name}`)
}

const servers = createHealthServers()
let bin
let stubEnv
let passed = 0

async function test(name, fn) {
  try {
    await fn()
    passed += 1
  } catch (error) {
    // AssertionError renders its generated message from the stack string, so
    // the label is prefixed there to survive Node's uncaught-exception output.
    error.stack = `[case ${passed + 1}: ${name}] ${error.stack}`
    throw error
  }
}

let caseCounter = 0
function makeStack({ compose, userTag = '0.1.1', analyticsTag = '0.1.1', extraEnv = '' } = {}) {
  const root = path.join(sandbox, `case-${++caseCounter}`)
  const dir = path.join(root, 'srv', 'mono-backend')
  const state = path.join(root, 'state')
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(state, { recursive: true })
  fs.mkdirSync(path.join(root, 'home'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'compose.yaml'), compose ?? 'name: mono-backend\nservices: {}\n')
  fs.writeFileSync(
    path.join(dir, '.env'),
    [
      `${userEnvKey}=${userTag}`,
      `${analyticsEnvKey}=${analyticsTag}`,
      'JWT_SECRET=test-only-secret-value-that-is-not-a-placeholder',
      extraEnv
    ]
      .filter(Boolean)
      .join('\n') + '\n'
  )
  fs.chmodSync(path.join(dir, '.env'), 0o600)
  return { root, dir, state }
}

function remote(stack, args, env = {}) {
  return runScriptWithStdin(script, args, {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    HOME: path.join(stack.root, 'home'),
    STUB_STATE_DIR: stack.state,
    ...stubEnv,
    ...env
  })
}

function file(stack, ...names) {
  return path.join(stack.dir, ...names)
}

function mode(target) {
  return fs.statSync(target).mode & 0o777
}

function lines(target) {
  return fs.existsSync(target) ? fs.readFileSync(target, 'utf8').split('\n').filter(Boolean) : []
}

const dockerCalls = stack => lines(path.join(stack.state, 'docker.log'))
const pulledTags = stack => lines(path.join(stack.state, 'pull.log'))
const countCalls = (stack, prefix) => dockerCalls(stack).filter(call => call.startsWith(prefix)).length

function report(result) {
  return `\n--- exit ${result.status} ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
}

function createLock(stack, pid) {
  fs.mkdirSync(file(stack, '.deploy.lock'))
  fs.writeFileSync(file(stack, '.deploy.lock', 'pid'), pid === '' ? '' : `${pid}\n`)
}

try {
  const ports = await servers.listen()
  bin = path.join(sandbox, 'bin')
  stubEnv = writeDeployStubs(bin, {
    ports,
    realCurl: findTool('curl'),
    realRealpath: findTool('realpath'),
    realLs: findTool('ls'),
    realCp: findTool('cp'),
    realMv: findTool('mv'),
    realMktemp: findTool('mktemp')
  })

  // ---------------------------------------------------------------- preflight

  await test('preflight is read-only and reports the plan', async () => {
    const stack = makeStack()
    const envBefore = fs.readFileSync(file(stack, '.env'))
    const result = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.match(result.stdout, /Compose config: ok/)
    assert.match(
      result.stdout,
      new RegExp(
        `user-server: env_tag=0\\.1\\.1 target=0\\.1\\.2 container=none image=${imagePrefix}/user-server:0\\.1\\.2 pullable=yes`
      )
    )
    assert.ok(result.stdout.trimEnd().endsWith('PREFLIGHT_OK'), result.stdout)
    assert.deepEqual(fs.readFileSync(file(stack, '.env')), envBefore)
    const calls = dockerCalls(stack)
    // Negative gate: the per-spec stage ran (image was inspected) yet nothing mutating followed.
    assert.ok(calls.includes(`manifest inspect ${imagePrefix}/user-server:0.1.2`), calls.join('\n'))
    assert.deepEqual(
      calls.filter(call => /^(pull |compose up |compose stop )/.test(call)),
      [],
      calls.join('\n')
    )
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
    assert.ok(!fs.existsSync(file(stack, '.rollback-prev')))
  })

  await test('preflight reports container state and warns when .env and running image disagree', async () => {
    const stack = makeStack()
    fs.writeFileSync(path.join(stack.state, 'container-user-server'), '')
    const result = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'], {
      STUB_RUNNING_TAG_USER_SERVER: '0.1.0'
    })
    assert.equal(result.status, 0, report(result))
    assert.match(
      result.stdout,
      /container=\[running restarting=false restarts=0 health=none\] running_image_tag=0\.1\.0/
    )
    assert.match(
      result.stdout,
      /WARNING: user-server \.env tag \(0\.1\.1\) differs from the running image tag \(0\.1\.0\)/
    )
  })

  await test('preflight refuses a deploy directory that is not unambiguously this project', async () => {
    const owner = makeStack()
    const byOwner = await remote(owner, ['preflight', owner.dir, 'user-server=0.1.2'], { STUB_DIR_OWNER_UID: '0' })
    assert.equal(byOwner.status, 1, report(byOwner))
    assert.match(byOwner.stderr, /is owned by uid '0' but this deploy runs as uid/)

    const project = makeStack({ compose: 'name: rsshub\nservices: {}\n' })
    const byProject = await remote(project, ['preflight', project.dir, 'user-server=0.1.2'])
    assert.equal(byProject.status, 1, report(byProject))
    assert.match(byProject.stderr, /is not the mono-backend compose project/)

    const quoted = makeStack({ compose: "name: 'mono-backend' # stack\nservices: {}\n" })
    const quotedOk = await remote(quoted, ['preflight', quoted.dir, 'user-server=0.1.2'])
    assert.equal(quotedOk.status, 0, report(quotedOk))

    const noTags = makeStack({ analyticsTag: undefined })
    fs.writeFileSync(
      file(noTags, '.env'),
      `${userEnvKey}=0.1.1\nJWT_SECRET=test-only-secret-value-that-is-not-a-placeholder\n`
    )
    const byTags = await remote(noTags, ['preflight', noTags.dir, 'user-server=0.1.2'])
    assert.equal(byTags.status, 1, report(byTags))
    assert.match(byTags.stderr, /does not define ANALYTICS_SERVER_IMAGE_TAG/)

    // Negative gate: rejections happen before any state inspection or change.
    for (const stack of [owner, project, noTags]) {
      assert.deepEqual(
        dockerCalls(stack).filter(call => call !== 'compose version'),
        [],
        dockerCalls(stack).join('\n')
      )
    }
  })

  await test('preflight rejects template secrets by key name without echoing the value', async () => {
    const stack = makeStack({
      extraEnv: 'GRPC_INTERNAL_TOKEN=replace-with-distinct-at-least-32-byte-grpc-token'
    })
    const result = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
    assert.equal(result.status, 1, report(result))
    assert.match(result.stderr, /placeholder values \('replace-with-'\) for: GRPC_INTERNAL_TOKEN/)
    assert.ok(!`${result.stdout}${result.stderr}`.includes('grpc-token'), 'value must not be echoed')
    assert.deepEqual(dockerCalls(stack), ['compose version'])
  })

  await test('preflight fails closed when the sentinel files are missing', async () => {
    const stack = makeStack()
    fs.rmSync(file(stack, '.env'))
    const result = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
    assert.equal(result.status, 1, report(result))
    assert.match(result.stderr, /run bootstrap-host\.sh first/)
  })

  await test('every phase rejects protected or malformed deploy directories', async () => {
    const stack = makeStack()
    for (const bad of ['/', '..', '/srv/../rsshub', path.join(stack.root, 'home')]) {
      const shapes = {
        preflight: ['preflight', bad, 'user-server=0.1.2'],
        'pre-sync': ['pre-sync', bad],
        apply: ['apply', bad, 'false', 'user-server=0.1.2']
      }
      for (const [phase, args] of Object.entries(shapes)) {
        const result = await remote(stack, args)
        assert.equal(result.status, 1, `${phase} ${bad}${report(result)}`)
        assert.match(result.stderr, /invalid VPS_DEPLOY_DIR|refusing to operate on protected path/)
      }
    }
    // Negative gate: every rejection happened at the tool check, before any state inspection.
    assert.deepEqual([...new Set(dockerCalls(stack))], ['compose version'], dockerCalls(stack).join('\n'))
  })

  await test('preflight treats a live deploy lock as blocking unless it is a read-only dry run', async () => {
    const live = makeStack()
    createLock(live, process.pid)
    const blocking = await remote(live, ['preflight', live.dir, 'user-server=0.1.2'])
    assert.equal(blocking.status, 1, report(blocking))
    assert.match(blocking.stderr, new RegExp(`another apply appears to be in progress.*pid ${process.pid}`))
    const dryRun = await remote(live, ['preflight', '--read-only', live.dir, 'user-server=0.1.2'])
    assert.equal(dryRun.status, 0, report(dryRun))
    assert.match(dryRun.stdout, /WARNING: another apply appears to be in progress/)
    assert.ok(dryRun.stdout.trimEnd().endsWith('PREFLIGHT_OK'))

    const empty = makeStack()
    createLock(empty, '')
    const emptyBlocking = await remote(empty, ['preflight', empty.dir, 'user-server=0.1.2'])
    assert.equal(emptyBlocking.status, 1, report(emptyBlocking))

    const stale = makeStack()
    createLock(stale, deadPid)
    const staleResult = await remote(stale, ['preflight', stale.dir, 'user-server=0.1.2'])
    assert.equal(staleResult.status, 0, report(staleResult))
    assert.match(staleResult.stdout, /WARNING: stale deploy lock found/)
  })

  await test('preflight surfaces an interrupted deploy: leftover snapshot and previous apply log', async () => {
    const stack = makeStack()
    fs.mkdirSync(file(stack, '.rollback-prev'))
    fs.writeFileSync(
      file(stack, '.rollback-prev', '.env'),
      `${userEnvKey}=0.0.9\n${analyticsEnvKey}=0.0.8\nJWT_SECRET=snapshot-secret-that-must-not-be-printed\n`
    )
    fs.writeFileSync(file(stack, '.deploy.log'), 'first line\nROLLED_BACK user-server=0.0.9\n')
    const result = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.match(
      result.stdout,
      /WARNING: leftover rollback snapshot.*snapshot tags: user-server=0\.0\.9 analytics-server=0\.0\.8/
    )
    assert.match(result.stdout, /ROLLED_BACK user-server=0\.0\.9/)
    assert.ok(!result.stdout.includes('snapshot-secret'), 'snapshot secrets must not be printed')
  })

  await test('preflight fails when the target image is not pullable', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['preflight', stack.dir, 'user-server=9.9.9'], {
      STUB_FAIL_MANIFEST_TAG: '9.9.9'
    })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stderr, /image ghcr\.io\/pan-z2l0ahvi\/mono\/user-server:9\.9\.9 is not pullable/)
    assert.ok(!result.stdout.includes('PREFLIGHT_OK'))
  })

  await test('preflight warns about a foreign listener on a service port', async () => {
    const foreign = makeStack()
    const foreignResult = await remote(foreign, ['preflight', foreign.dir, 'user-server=0.1.2'], {
      STUB_SS_LISTEN_PORTS: '8080'
    })
    assert.equal(foreignResult.status, 0, report(foreignResult))
    assert.match(foreignResult.stdout, /WARNING: port 8080 is already used by another process \(127\.0\.0\.1:8080 \)/)

    const ours = makeStack()
    fs.writeFileSync(path.join(ours.state, 'container-user-server'), '')
    const oursResult = await remote(ours, ['preflight', ours.dir, 'user-server=0.1.2'], {
      STUB_SS_LISTEN_PORTS: '8080'
    })
    assert.equal(oursResult.status, 0, report(oursResult))
    assert.match(oursResult.stdout, /Port 8080: used by the user-server container/)
    assert.ok(!oursResult.stdout.includes('already used by another process'))

    // A stopped project container is not the listener: the foreign-port warning must win.
    const stopped = makeStack()
    fs.writeFileSync(path.join(stopped.state, 'container-user-server'), '')
    const stoppedResult = await remote(stopped, ['preflight', stopped.dir, 'user-server=0.1.2'], {
      STUB_SS_LISTEN_PORTS: '8080',
      STUB_STOPPED_SERVICES: 'user-server'
    })
    assert.equal(stoppedResult.status, 0, report(stoppedResult))
    assert.match(stoppedResult.stdout, /WARNING: port 8080 is already used by another process/)
    assert.ok(!stoppedResult.stdout.includes('Port 8080: used by the user-server container'))
  })

  await test('preflight rejects unknown services and non-SemVer tags before touching docker state', async () => {
    const stack = makeStack()
    const unknown = await remote(stack, ['preflight', stack.dir, 'foo-server=1.0.0'])
    assert.equal(unknown.status, 1, report(unknown))
    assert.match(unknown.stderr, /unknown service 'foo-server'/)
    const latest = await remote(stack, ['preflight', stack.dir, 'user-server=latest'])
    assert.equal(latest.status, 1, report(latest))
    assert.match(latest.stderr, /invalid SemVer tag 'latest'/)
    // Negative gate: only read-only environment probes ran; no image or container lookup.
    assert.deepEqual(
      dockerCalls(stack).filter(call => /compose ps|manifest inspect|^pull |compose up /.test(call)),
      [],
      dockerCalls(stack).join('\n')
    )
  })

  // ----------------------------------------------------------------- pre-sync

  await test('pre-sync snapshots .env and compose.yaml into a private directory', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['pre-sync', stack.dir])
    assert.equal(result.status, 0, report(result))
    assert.equal(mode(file(stack, '.rollback-prev')), 0o700)
    assert.equal(mode(file(stack, '.rollback-prev', '.env')), 0o600)
    assert.equal(
      fs.readFileSync(file(stack, '.rollback-prev', '.env'), 'utf8'),
      fs.readFileSync(file(stack, '.env'), 'utf8')
    )
    assert.equal(
      fs.readFileSync(file(stack, '.rollback-prev', 'compose.yaml'), 'utf8'),
      fs.readFileSync(file(stack, 'compose.yaml'), 'utf8')
    )
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
  })

  // -------------------------------------------------------------------- apply

  await test('apply deploys a new tag and leaves no lock, snapshot or stale permissions behind', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.match(result.stdout, /Healthcheck passed for user-server/)
    assert.match(result.stdout, /DEPLOYED user-server=0\.1\.2 previous=0\.1\.1/)
    assert.match(result.stdout, /DEPLOY_OK/)
    assert.ok(result.stdout.trimEnd().endsWith('APPLY_EXIT=0'), result.stdout)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
    assert.equal(readEnvValue(file(stack, '.env'), 'JWT_SECRET'), 'test-only-secret-value-that-is-not-a-placeholder')
    assert.equal(mode(file(stack, '.env')), 0o600)
    assert.equal(mode(stack.dir), 0o750)
    assert.ok(!fs.existsSync(file(stack, '.rollback-prev')))
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
    assert.equal(mode(file(stack, '.deploy.log')), 0o600)

    const calls = dockerCalls(stack)
    const pull = calls.indexOf(`pull ${imagePrefix}/user-server:0.1.2`)
    const up = calls.indexOf('compose up -d --no-deps user-server')
    assert.ok(pull !== -1 && up !== -1, calls.join('\n'))
    assert.ok(pull < up, 'the image must be pulled before the service is recreated')
    assert.ok(calls.includes('compose up -d --no-deps --no-recreate --wait --wait-timeout 60 postgres'))
    assert.ok(!calls.includes('compose stop user-server'))
  })

  await test('apply of analytics-server does not touch postgres', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['apply', stack.dir, 'false', 'analytics-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.match(result.stdout, /DEPLOYED analytics-server=0\.1\.2 previous=0\.1\.1/)
    const calls = dockerCalls(stack)
    assert.ok(!calls.some(call => call.endsWith(' postgres')), calls.join('\n'))
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assert.equal(readEnvValue(file(stack, '.env'), analyticsEnvKey), '0.1.2')
  })

  await test('a failed pull changes nothing and restores the synced compose.yaml', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.appendFileSync(file(stack, 'compose.yaml'), '# synced by this deploy\n')
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], {
      STUB_FAIL_PULL_TAG: '0.1.2'
    })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /APPLY_EXIT=1/)
    // Negative gate: the pull was attempted, then the script stopped before writing .env.
    assert.deepEqual(pulledTags(stack), ['0.1.2'])
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
    assert.ok(!dockerCalls(stack).some(call => call.startsWith('compose up -d --no-deps user-server')))
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
  })

  await test('with an external database (postgres not active) the dependency step is skipped', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], {
      STUB_SERVICES: 'user-server analytics-server'
    })
    assert.equal(result.status, 0, report(result))
    assert.ok(
      !dockerCalls(stack).some(call => call.includes('--no-recreate')),
      `no dependency bring-up may run: ${dockerCalls(stack).join('\n')}`
    )
    assert.ok(dockerCalls(stack).includes('compose config --services'))
    assert.match(result.stdout, /DEPLOY_OK/)
  })

  await test('a compose config failure after sync restores the previous compose.yaml before pulling', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.appendFileSync(file(stack, 'compose.yaml'), '# broken on the VPS\n')
    const envBefore = fs.readFileSync(file(stack, '.env'))
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], { STUB_FAIL_CONFIG: '1' })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /docker compose config -q failed after sync/)
    assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
    assert.deepEqual(fs.readFileSync(file(stack, '.env')), envBefore)
    assert.deepEqual(pulledTags(stack), [])
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
  })

  await test('a failed compose up rolls back to the previous tag like a failed health check', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], {
      STUB_FAIL_UP_ONCE: 'user-server'
    })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /deployment failed for user-server:0\.1\.2/)
    assert.match(result.stdout, /ROLLED_BACK user-server=0\.1\.1/)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assert.deepEqual(pulledTags(stack), ['0.1.2', '0.1.1'])
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
  })

  await test('an unhealthy new tag rolls back to the previous tag and reports it', async () => {
    const stack = makeStack()
    // Ready only once the previous image has been pulled back.
    servers.readiness['user-server'] = () => pulledTags(stack).includes('0.1.1')
    try {
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /ERROR: internal \/health\/live \+ \/health\/ready timed out for user-server/)
      assert.match(result.stdout, /ROLLED_BACK user-server=0\.1\.1/)
      assert.ok(!result.stdout.includes('DEPLOY_OK'))
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
      assert.equal(countCalls(stack, 'compose up -d --no-deps user-server'), 2)
      assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a rollback that stays unhealthy restores the previous compose.yaml', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.appendFileSync(file(stack, 'compose.yaml'), '# synced by this deploy\n')
    servers.readiness['user-server'] = () => false
    try {
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /ROLLBACK_UNHEALTHY user-server/)
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
      assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a rollback that recovers after restoring the previous compose.yaml reports it as rolled back', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.appendFileSync(file(stack, 'compose.yaml'), '# synced by this deploy\n')
    // Healthy only while the original compose.yaml is on disk.
    servers.readiness['user-server'] = () =>
      !fs.readFileSync(file(stack, 'compose.yaml'), 'utf8').includes('synced by this deploy')
    try {
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /ROLLED_BACK user-server=0\.1\.1 \(previous compose\.yaml restored\)/)
      assert.ok(!result.stdout.includes('ROLLBACK_UNHEALTHY'))
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
      assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a failure while restoring the compose snapshot aborts the apply instead of being swallowed', async () => {
    // Guards the `set +e; ( set -euo pipefail; apply_inner ... ); rc=$?` shape: a
    // `( ... ) || rc=$?` subshell would lose errexit and continue into the
    // ROLLBACK_UNAVAILABLE path although the snapshot was never restored.
    const stack = makeStack({ userTag: '0.1.2' })
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.writeFileSync(file(stack, 'compose.yaml'), 'name: mono-backend\nservices: {}\n# broken on the VPS\n')
    servers.readiness['user-server'] = () => false
    try {
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], { STUB_FAIL_CP: '1' })
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /APPLY_EXIT=1/)
      assert.match(result.stdout, /cp stub: forced failure/)
      assert.match(result.stdout, /Restoring previous compose\.yaml from/)
      assert.ok(!result.stdout.includes('ROLLBACK_UNAVAILABLE'), result.stdout)
      assert.ok(!result.stdout.includes('CONFIG_ROLLED_BACK'), result.stdout)
      assert.ok(!result.stdout.includes('DEPLOY_OK'), result.stdout)
      assert.ok(!fs.existsSync(file(stack, '.deploy.lock')), 'the lock must still be released')
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a failed .env write stops before starting the service and restores the compose snapshot', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.appendFileSync(file(stack, 'compose.yaml'), '# synced by this deploy\n')
    const envBefore = fs.readFileSync(file(stack, '.env'))
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], { STUB_FAIL_MKTEMP: '1' })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /mktemp stub: forced failure/)
    assert.match(result.stdout, /could not record 0\.1\.2 for user-server in \.env; the service was not started/)
    assert.match(result.stdout, /Restoring previous compose\.yaml/)
    assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
    assert.deepEqual(fs.readFileSync(file(stack, '.env')), envBefore)
    assert.ok(!dockerCalls(stack).some(call => call.startsWith('compose up -d --no-deps user-server')))
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
    assert.deepEqual(
      fs.readdirSync(stack.dir).filter(name => name.startsWith('.env.tmp.')),
      [],
      'no temporary .env file may be left behind'
    )
  })

  await test('a rollback tag that cannot be written reports ROLLBACK_UNAVAILABLE and restores the compose snapshot', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.writeFileSync(file(stack, 'compose.yaml'), 'name: mono-backend\nservices: {}\n# broken on the VPS\n')
    servers.readiness['user-server'] = () => false
    try {
      // The first .env write (new tag) succeeds; the rollback write (second) fails.
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], {
        STUB_FAIL_ENV_WRITE_AFTER: '2'
      })
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /could not write the previous tag 0\.1\.1 back to \.env/)
      assert.match(result.stdout, /ROLLBACK_UNAVAILABLE user-server=0\.1\.2 reason=rollback-write-failed/)
      assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
      assert.ok(dockerCalls(stack).includes('compose stop user-server'))
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
      assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
      assert.deepEqual(
        fs.readdirSync(stack.dir).filter(name => name.startsWith('.env.tmp.')),
        [],
        'no temporary .env file may be left behind'
      )
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a failing second service keeps the first service and the new compose.yaml', async () => {
    const stack = makeStack()
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    const synced = 'name: mono-backend\nservices: {}\n# synced by this deploy\n'
    fs.writeFileSync(file(stack, 'compose.yaml'), synced)
    servers.readiness['analytics-server'] = () => false
    try {
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2', 'analytics-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /DEPLOYED user-server=0\.1\.2 previous=0\.1\.1/)
      assert.match(result.stdout, /ROLLBACK_UNHEALTHY analytics-server/)
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
      assert.equal(readEnvValue(file(stack, '.env'), analyticsEnvKey), '0.1.1')
      assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), synced)
    } finally {
      servers.readiness['analytics-server'] = () => true
    }
  })

  await test('an unhealthy same-tag redeploy falls back to the previous compose.yaml before stopping anything', async () => {
    const stack = makeStack({ userTag: '0.1.2' })
    assert.equal((await remote(stack, ['pre-sync', stack.dir])).status, 0)
    fs.writeFileSync(file(stack, 'compose.yaml'), 'name: mono-backend\nservices: {}\n# broken on the VPS\n')
    // Ready only after the second `up`, i.e. once the previous compose.yaml is back.
    servers.readiness['user-server'] = () => countCalls(stack, 'compose up -d --no-deps user-server') >= 2
    try {
      const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /target tag 0\.1\.2 equals the tag currently recorded/)
      assert.match(result.stdout, /CONFIG_ROLLED_BACK user-server=0\.1\.2 \(previous compose\.yaml restored\)/)
      assert.equal(fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'), 'name: mono-backend\nservices: {}\n')
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
      assert.ok(
        !dockerCalls(stack).includes('compose stop user-server'),
        'nothing must be stopped when config rollback works'
      )
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('an unhealthy same-tag redeploy without a snapshot stops the crash-looping container', async () => {
    const stack = makeStack({ userTag: '0.1.2' })
    servers.readiness['user-server'] = () => false
    try {
      const result = await remote(stack, ['apply', stack.dir, 'true', 'user-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /ROLLBACK_UNAVAILABLE user-server=0\.1\.2 reason=target-equals-current/)
      assert.ok(dockerCalls(stack).includes('compose stop user-server'))
      assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
      assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a failed first deploy without any recorded tag stops the container and keeps .env interpolable', async () => {
    const stack = makeStack({ userTag: '' })
    servers.readiness['user-server'] = () => false
    try {
      const result = await remote(stack, ['apply', stack.dir, 'true', 'user-server=0.1.2'])
      assert.equal(result.status, 1, report(result))
      assert.match(result.stdout, /ROLLBACK_UNAVAILABLE user-server=0\.1\.2 reason=no-previous-tag/)
      assert.ok(dockerCalls(stack).includes('compose stop user-server'))
      assert.match(fs.readFileSync(file(stack, '.env'), 'utf8'), new RegExp(`^${userEnvKey}=0\\.1\\.2$`, 'm'))
    } finally {
      servers.readiness['user-server'] = () => true
    }
  })

  await test('a crash-looping container is detected and the previous tag is restored', async () => {
    const stack = makeStack()
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'], {
      STUB_RESTARTING: 'true'
    })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /ERROR: user-server entered crash-loop \(running=true, restarting=true, restarts=0\)/)
    assert.match(result.stdout, /ROLLBACK_UNHEALTHY user-server/)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assert.deepEqual(pulledTags(stack), ['0.1.2', '0.1.1'])
  })

  await test('apply refuses to run while another apply holds the lock', async () => {
    const stack = makeStack()
    createLock(stack, process.pid)
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
    assert.equal(result.status, 1, report(result))
    assert.match(result.stderr, /another apply appears to be in progress/)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assert.deepEqual(pulledTags(stack), [])
    assert.ok(fs.existsSync(file(stack, '.deploy.lock')), "the other apply's lock must be left in place")
  })

  await test('apply takes over a stale lock and releases its own lock on every exit path', async () => {
    const stack = makeStack()
    createLock(stack, deadPid)
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.match(result.stdout, /taking over stale deploy lock/)
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))

    const failing = makeStack({ userTag: '0.1.2' })
    createLock(failing, deadPid)
    servers.readiness['user-server'] = () => false
    try {
      const failed = await remote(failing, ['apply', failing.dir, 'true', 'user-server=0.1.2'])
      assert.equal(failed.status, 1, report(failed))
    } finally {
      servers.readiness['user-server'] = () => true
    }
    assert.ok(!fs.existsSync(file(failing, '.deploy.lock')))
  })

  await test('apply treats a lock with an empty pid as in progress', async () => {
    const stack = makeStack()
    createLock(stack, '')
    const result = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
    assert.equal(result.status, 1, report(result))
    assert.match(result.stderr, /another apply appears to be in progress/)
    assert.deepEqual(pulledTags(stack), [])
  })

  await test('apply rejects template secrets and invalid specs before acquiring the lock', async () => {
    const placeholder = makeStack({ extraEnv: 'JWT_SECRET=replace-with-x' })
    const rejected = await remote(placeholder, ['apply', placeholder.dir, 'false', 'user-server=0.1.2'])
    assert.equal(rejected.status, 1, report(rejected))
    assert.match(rejected.stderr, /placeholder values/)
    assert.ok(!fs.existsSync(file(placeholder, '.deploy.lock')))

    const invalid = makeStack()
    const badSpec = await remote(invalid, ['apply', invalid.dir, 'false', 'user-server=not-a-version'])
    assert.equal(badSpec.status, 1, report(badSpec))
    assert.match(badSpec.stderr, /invalid SemVer tag/)
    assert.ok(!fs.existsSync(file(invalid, '.deploy.lock')))
    assert.deepEqual(pulledTags(invalid), [])
  })

  await test('the placeholder gate also catches Compose-legal dotenv spellings', async () => {
    const spellings = [
      '  JWT_SECRET=replace-with-x',
      'export GRPC_INTERNAL_TOKEN=replace-with-y',
      'DATABASE_URL: replace-with-z'
    ]
    for (const line of spellings) {
      const stack = makeStack()
      fs.appendFileSync(file(stack, '.env'), `${line}\n`)
      const preflight = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
      assert.equal(preflight.status, 1, `${line}: ${report(preflight)}`)
      assert.match(preflight.stderr, /placeholder values \(.+\) for: (JWT_SECRET|GRPC_INTERNAL_TOKEN|DATABASE_URL)/)
      assert.doesNotMatch(preflight.stderr, /replace-with-[xyz]/, `${line}: only key names may be printed`)
      const apply = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
      assert.equal(apply.status, 1, `${line}: ${report(apply)}`)
      assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
      assert.deepEqual(pulledTags(stack), [])
    }
  })

  await test('an export-spelled tag line is read and rewritten in place', async () => {
    const stack = makeStack()
    const envFile = file(stack, '.env')
    fs.writeFileSync(
      envFile,
      [
        `export ${userEnvKey}=0.1.1`,
        `${analyticsEnvKey}=0.1.1`,
        'JWT_SECRET=test-only-secret-value-that-is-not-a-placeholder'
      ].join('\n') + '\n'
    )
    const preflight = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
    assert.equal(preflight.status, 0, report(preflight))
    assert.match(preflight.stdout, /user-server: env_tag=0\.1\.1 target=0\.1\.2/)
    const apply = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
    assert.equal(apply.status, 0, report(apply))
    assert.match(apply.stdout, /DEPLOYED user-server=0\.1\.2 previous=0\.1\.1/)
    const linesAfter = lines(envFile).filter(line => line.includes(userEnvKey))
    assert.deepEqual(linesAfter, [`${userEnvKey}=0.1.2`])
    assert.equal(readEnvValue(envFile, analyticsEnvKey), '0.1.1')
  })

  await test('every phase keeps running to its final marker although the script arrives on stdin', async () => {
    const stack = makeStack()
    const preflight = await remote(stack, ['preflight', stack.dir, 'user-server=0.1.2'])
    const preSync = await remote(stack, ['pre-sync', stack.dir])
    const apply = await remote(stack, ['apply', stack.dir, 'false', 'user-server=0.1.2'])
    for (const result of [preflight, preSync, apply]) {
      assert.equal(result.status, 0, report(result))
    }
    // Each closing line is emitted after the phase body detached stdin; a swallowed
    // script stream would end the output before them.
    assert.ok(preflight.stdout.trimEnd().endsWith('PREFLIGHT_OK'))
    assert.ok(
      preSync.stdout.trimEnd().endsWith(`Pre-sync snapshot ready at ${fs.realpathSync(stack.dir)}/.rollback-prev`),
      `expected path ${fs.realpathSync(stack.dir)}\n${report(preSync)}`
    )
    assert.ok(apply.stdout.trimEnd().endsWith('APPLY_EXIT=0'))
  })

  process.stdout.write(`${RELATIVE}: ${passed} cases\n${RELATIVE}: all assertions passed\n`)
} finally {
  servers.close()
  fs.rmSync(sandbox, { recursive: true, force: true })
}
