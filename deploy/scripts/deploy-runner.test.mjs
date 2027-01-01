// Behavior tests for deploy/scripts/deploy-runner.sh. The real runner script
// runs end to end against transport stubs: the ssh stub replays the stdin
// transport locally (`bash -s` with deploy-remote.sh on stdin), the rsync stub
// runs the real rsync against a sandbox directory, and the remote half works
// against the shared docker stubs and real local HTTP health servers.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { createHealthServers, readEnvValue, writeDeployStubs, writeTransportStubs } from './deploy-test-stubs.mjs'

const RELATIVE = 'deploy/scripts/deploy-runner.test.mjs'
const repoRoot = path.resolve(import.meta.dirname, '../..')
const deployRoot = path.join(repoRoot, 'deploy')
const script = path.join(deployRoot, 'scripts', 'deploy-runner.sh')
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-deploy-runner-'))
const userEnvKey = 'USER_SERVER_IMAGE_TAG'
const analyticsEnvKey = 'ANALYTICS_SERVER_IMAGE_TAG'
const host = '127.0.0.1'
const port = '2222'
const user = 'mono-deploy'
const keyFileNames = { identity: 'vps_id_ed25519', knownHosts: 'vps_known_hosts' }
// Hand-written copies of the contract, independent of the runner's own lists.
const rsyncExcludes = [
  '--exclude=.env',
  '--exclude=compose.override.yaml',
  '--exclude=compose.override.yml',
  '--exclude=docker-compose.override.yaml',
  '--exclude=docker-compose.override.yml',
  '--exclude=backups/',
  '--exclude=certs/',
  '--exclude=.rollback-prev/',
  '--exclude=.deploy.lock',
  '--exclude=.deploy.lock.stale.*',
  '--exclude=.deploy.log',
  '--exclude=*.mjs',
  '--exclude=nginx/'
]
const keyOptions = keyDir => [
  '-i',
  `${keyDir}/${keyFileNames.identity}`,
  '-p',
  port,
  '-o',
  'StrictHostKeyChecking=yes',
  '-o',
  `UserKnownHostsFile=${keyDir}/${keyFileNames.knownHosts}`,
  '-o',
  'IdentitiesOnly=yes',
  '-o',
  'BatchMode=yes'
]

function findTool(name) {
  for (const entry of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(entry, name)
    if (entry && fs.existsSync(candidate)) return candidate
  }
  throw new Error(`tool not found on PATH: ${name}`)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function fingerprintOf(privateKeyFile) {
  const result = spawnSync('ssh-keygen', ['-l', '-f', privateKeyFile], { encoding: 'utf8' })
  assert.equal(result.status, 0, `ssh-keygen -l failed: ${result.stderr}`)
  return /SHA256:[A-Za-z0-9+/=]+/.exec(result.stdout)[0]
}

function generateKey(name) {
  const file = path.join(sandbox, 'keys', name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const result = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', file], {
    stdio: 'ignore'
  })
  assert.equal(result.status, 0, `ssh-keygen failed for ${name}`)
  return file
}

// Public smoke target: records every hit and can be switched to answer 503.
function createSmokeServer() {
  const hits = []
  let status = 200
  const server = http.createServer((request, response) => {
    hits.push(request.url)
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(status === 200 ? '{"status":"ok"}' : '{"error":{"code":"not_ready","message":"not ready"}}')
  })
  return {
    hits,
    setStatus(value) {
      status = value
    },
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, host, () => resolve(`http://${host}:${server.address().port}`))
      })
    },
    close() {
      server.close()
    }
  }
}

let caseCounter = 0
function makeStack({ userTag = '0.1.1', analyticsTag = '0.1.1' } = {}) {
  const root = path.join(sandbox, `case-${++caseCounter}`)
  const dir = path.join(root, 'srv', 'mono-backend')
  const state = path.join(root, 'state')
  const runnerTemp = path.join(root, 'runner-temp')
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(state, { recursive: true })
  fs.mkdirSync(runnerTemp, { recursive: true })
  fs.mkdirSync(path.join(root, 'home'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'compose.yaml'), 'name: mono-backend\nservices: {}\n')
  fs.writeFileSync(
    path.join(dir, '.env'),
    [
      `${userEnvKey}=${userTag}`,
      `${analyticsEnvKey}=${analyticsTag}`,
      'JWT_SECRET=test-only-secret-value-that-is-not-a-placeholder'
    ].join('\n') + '\n'
  )
  fs.chmodSync(path.join(dir, '.env'), 0o600)
  return { root, dir, state, runnerTemp }
}

function runnerEnv(stack, overrides = {}) {
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    HOME: path.join(stack.root, 'home'),
    RUNNER_TEMP: stack.runnerTemp,
    STUB_STATE_DIR: stack.state,
    STUB_SANDBOX_ROOT: sandbox,
    ...stubEnv,
    ...transportEnv,
    VPS_HOST: host,
    VPS_PORT: port,
    VPS_USER: user,
    VPS_SSH_KEY: privateKey,
    VPS_HOST_KEY: knownHostsLine,
    VPS_DEPLOY_DIR: stack.dir
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[name]
    else env[name] = value
  }
  return env
}

function run(stack, args, overrides = {}) {
  return new Promise(resolve => {
    const child = spawn('bash', [script, ...args], {
      env: runnerEnv(stack, overrides),
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => {
      stdout += chunk
    })
    child.stderr.on('data', chunk => {
      stderr += chunk
    })
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }))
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

const transport = stack => lines(path.join(stack.state, 'transport.log'))

function sshCalls(stack) {
  return lines(path.join(stack.state, 'ssh.log')).map(line =>
    Object.fromEntries(
      line.split('|').map(field => {
        const separator = field.indexOf('=')
        return [field.slice(0, separator), field.slice(separator + 1)]
      })
    )
  )
}

// The transport log line `rsync -avi --delete … -e <ssh command> <src> <dest>`
// split into its parts.
function parseRsync(call) {
  const match = /^rsync ((?:--?\S+ )+)-e (ssh .+) (\S+) (\S+)$/.exec(call)
  assert.ok(match, `unparsable rsync call: ${call}`)
  return { args: match[1].trim().split(' '), rsh: match[2].split(' '), src: match[3], dest: match[4] }
}

// The ssh stub records the private key directory per invocation; the rsync
// command embeds the same paths, so tests read it back from the first call.
function callKeyDir(stack) {
  const call = sshCalls(stack)[0]
  assert.ok(call, 'expected an ssh invocation before rsync')
  return call.key_dir
}

function report(result) {
  return `\n--- exit ${result.status} ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
}

function assertKeyStagedAndRemoved(stack, result) {
  const calls = sshCalls(stack)
  assert.ok(calls.length > 0, 'expected at least one ssh invocation')
  for (const call of calls) {
    assert.equal(call.target, `${user}@${host}`, call.cmd)
    assert.equal(call.port, port, call.cmd)
    assert.equal(call.key_fp, deployKeyFingerprint, 'the staged key must be the VPS_SSH_KEY given to the runner')
    assert.ok(
      call.key_dir.startsWith(`${stack.runnerTemp}${path.sep}`) &&
        /^mono-deploy-runner\.[A-Za-z0-9]+$/.test(path.basename(call.key_dir)),
      `key dir must live under RUNNER_TEMP: ${call.key_dir}`
    )
    assert.ok(!fs.existsSync(call.key_dir), `key dir must be removed after the run: ${call.key_dir}`)
  }
  for (const output of [result.stdout, result.stderr]) {
    assert.ok(!output.includes('PRIVATE KEY'), 'key material must never be printed')
    assert.ok(!output.includes(hostPublicKey), 'the host key must never be printed')
  }
  assert.deepEqual(fs.readdirSync(stack.runnerTemp), [], 'RUNNER_TEMP must be left empty')
}

const servers = createHealthServers()
const smoke = createSmokeServer()
let bin
let stubEnv
let transportEnv
let privateKey
let hostPublicKey
let knownHostsLine
let deployKeyFingerprint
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

try {
  const ports = await servers.listen()
  const smokeOrigin = await smoke.listen()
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
  transportEnv = writeTransportStubs(bin, { realRsync: findTool('rsync') })
  const deployKey = generateKey('deploy')
  const hostKey = generateKey('host')
  privateKey = fs.readFileSync(deployKey, 'utf8')
  deployKeyFingerprint = fingerprintOf(deployKey)
  hostPublicKey = spawnSync('ssh-keygen', ['-y', '-f', hostKey], { encoding: 'utf8' }).stdout.trim()
  knownHostsLine = `[${host}]:${port} ${hostPublicKey}`

  // ------------------------------------------------------------ happy path

  await test('happy path runs preflight → pre-sync → rsync → apply and ends with DEPLOY_RUN_OK', async () => {
    const stack = makeStack()
    const result = await run(stack, ['user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assertKeyStagedAndRemoved(stack, result)

    const [keyDir] = sshCalls(stack).map(call => call.key_dir)
    assert.deepEqual(
      transport(stack),
      [
        `ssh bash -s -- preflight ${stack.dir} user-server=0.1.2`,
        `ssh bash -s -- pre-sync ${stack.dir}`,
        `rsync -avi --delete ${rsyncExcludes.join(' ')} -e ssh ${[
          ...keyOptions(keyDir),
          '-o',
          'ConnectTimeout=15',
          '-o',
          'ServerAliveInterval=15',
          '-o',
          'ServerAliveCountMax=4'
        ].join(' ')} ${deployRoot}/ ${user}@${host}:${stack.dir}/`,
        `ssh bash -s -- apply ${stack.dir} false user-server=0.1.2`
      ],
      transport(stack).join('\n')
    )

    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
    assert.equal(readEnvValue(file(stack, '.env'), analyticsEnvKey), '0.1.1')
    for (const synced of [
      'README.md',
      '.env.example',
      'compose.yaml',
      'scripts/deploy-remote.sh',
      'scripts/deploy-runner.sh'
    ]) {
      assert.ok(fs.existsSync(file(stack, ...synced.split('/'))), `expected ${synced} to be synced`)
    }
    for (const skipped of [
      'scripts/deploy-remote.test.mjs',
      'scripts/deploy-test-stubs.mjs',
      'scripts/deploy-runner.test.mjs',
      'nginx',
      '.rollback-prev',
      '.deploy.lock'
    ]) {
      assert.ok(!fs.existsSync(file(stack, ...skipped.split('/'))), `${skipped} must not be synced or left behind`)
    }
    // APPLY_EXIT is printed after the on-disk log is replayed, so the log holds
    // the apply body only.
    assert.match(fs.readFileSync(file(stack, '.deploy.log'), 'utf8'), /DEPLOY_OK/)
    assert.match(result.stdout, /DEPLOY_OK\nAPPLY_EXIT=0/)
    assert.equal(mode(file(stack, '.deploy.log')), 0o600)
    assert.equal(mode(stack.dir), 0o750)
    assert.match(result.stdout, /DEPLOYED user-server=0\.1\.2 previous=0\.1\.1/)
    assert.ok(result.stdout.trimEnd().endsWith('DEPLOY_RUN_OK'), result.stdout)
  })

  await test('all services forward both specs, in order, to preflight and apply', async () => {
    const stack = makeStack()
    const specs = 'user-server=0.1.2 analytics-server=0.1.3'
    const result = await run(stack, ['user-server=0.1.2', 'analytics-server=0.1.3'])
    assert.equal(result.status, 0, report(result))
    assert.deepEqual(
      transport(stack),
      [
        `ssh bash -s -- preflight ${stack.dir} ${specs}`,
        `ssh bash -s -- pre-sync ${stack.dir}`,
        transport(stack)[2],
        `ssh bash -s -- apply ${stack.dir} false ${specs}`
      ],
      transport(stack).join('\n')
    )
    assert.match(transport(stack)[2], /^rsync -avi --delete /)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
    assert.equal(readEnvValue(file(stack, '.env'), analyticsEnvKey), '0.1.3')
    assert.match(result.stdout, /DEPLOYED analytics-server=0\.1\.3 previous=0\.1\.1/)
  })

  // --------------------------------------------------------------- dry-run

  await test('dry-run stays read-only: preflight --read-only, rsync -n, no pre-sync or apply', async () => {
    const stack = makeStack()
    const envBefore = fs.readFileSync(file(stack, '.env'))
    fs.writeFileSync(file(stack, 'stale.txt'), 'leftover\n')
    fs.writeFileSync(file(stack, '.deploy.log'), 'previous apply log\n')
    fs.writeFileSync(file(stack, '.deploy.lock.stale.123'), 'leftover stale lock\n')
    const result = await run(stack, ['--dry-run', 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assertKeyStagedAndRemoved(stack, result)

    const sequence = transport(stack)
    assert.equal(sequence.length, 2, sequence.join('\n'))
    assert.equal(sequence[0], `ssh bash -s -- preflight --read-only ${stack.dir} user-server=0.1.2`)
    const sync = parseRsync(sequence[1])
    assert.deepEqual(sync.args, ['-ani', '--delete', ...rsyncExcludes])
    assert.deepEqual(sync.rsh, [
      'ssh',
      ...keyOptions(callKeyDir(stack)),
      '-o',
      'ConnectTimeout=15',
      '-o',
      'ServerAliveInterval=15',
      '-o',
      'ServerAliveCountMax=4'
    ])
    assert.equal(sync.src, `${deployRoot}/`)
    assert.equal(sync.dest, `${user}@${host}:${stack.dir}/`)

    assert.match(result.stdout, /PREFLIGHT_OK/)
    assert.match(result.stdout, /^\*deleting\s+stale\.txt$/m)
    assert.doesNotMatch(
      result.stdout,
      /^\*deleting\s+(\.env|\.deploy\.log|\.deploy\.lock|\.deploy\.lock\.stale|\.rollback-prev|compose\.override\.yaml|backups|certs|nginx)/m
    )
    assert.ok(result.stdout.includes('.env'), 'the dry-run must still report real differences')
    assert.ok(result.stdout.trimEnd().endsWith('DRY_RUN_OK'), result.stdout)

    // Negative gate: the plan listed real changes, yet nothing on the "VPS" moved.
    assert.deepEqual(fs.readFileSync(file(stack, '.env')), envBefore)
    assert.ok(fs.existsSync(file(stack, 'stale.txt')))
    assert.equal(fs.readFileSync(file(stack, '.deploy.log'), 'utf8'), 'previous apply log\n')
    assert.ok(!fs.existsSync(file(stack, '.rollback-prev')))
    assert.ok(!fs.existsSync(file(stack, '.deploy.lock')))
  })

  await test('dry-run with --skip-config-sync performs only the read-only preflight', async () => {
    const stack = makeStack()
    const result = await run(stack, ['--dry-run', '--skip-config-sync', 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.deepEqual(transport(stack), [`ssh bash -s -- preflight --read-only ${stack.dir} user-server=0.1.2`])
    assert.match(result.stdout, /config sync skipped \(--skip-config-sync\)/)
    assert.ok(result.stdout.trimEnd().endsWith('DRY_RUN_OK'), result.stdout)
  })

  // ------------------------------------------------------ skip-config-sync

  await test('--skip-config-sync deploys with the VPS compose.yaml: no snapshot, no rsync', async () => {
    const stack = makeStack()
    fs.writeFileSync(file(stack, 'stale.txt'), 'must survive: nothing is synced\n')
    const result = await run(stack, ['--skip-config-sync', 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.deepEqual(
      transport(stack),
      [
        `ssh bash -s -- preflight ${stack.dir} user-server=0.1.2`,
        `ssh bash -s -- apply ${stack.dir} true user-server=0.1.2`
      ],
      transport(stack).join('\n')
    )
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
    assert.ok(fs.existsSync(file(stack, 'stale.txt')))
    assert.ok(!fs.existsSync(file(stack, 'README.md')), 'no repo file may arrive without the sync')
    assert.ok(!fs.existsSync(file(stack, '.rollback-prev')))
    assert.ok(result.stdout.trimEnd().endsWith('DEPLOY_RUN_OK'), result.stdout)
  })

  // --------------------------------------------------------------- rsync

  await test('excluded files survive the real --delete sync while stray extras are removed', async () => {
    const stack = makeStack()
    const survivors = {
      'compose.override.yaml': 'services: {}\n',
      'compose.override.yml': 'services: {}\n',
      'docker-compose.override.yml': 'services: {}\n',
      'backups/dump.sql': '-- dump\n',
      'certs/client.pem': '-----BEGIN CERTIFICATE-----\n',
      'nginx/old.conf': 'server {}\n',
      'scripts/keep.mjs': 'export {}\n'
    }
    for (const [name, content] of Object.entries(survivors)) {
      const target = file(stack, ...name.split('/'))
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, content)
    }
    fs.writeFileSync(file(stack, 'stale.txt'), 'leftover\n')
    const result = await run(stack, ['user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    // Negative gate: the sync really ran with --delete (stale.txt is gone).
    assert.ok(!fs.existsSync(file(stack, 'stale.txt')))
    assert.ok(fs.existsSync(file(stack, 'README.md')))
    for (const [name, content] of Object.entries(survivors)) {
      const target = file(stack, ...name.split('/'))
      assert.ok(fs.existsSync(target), `${name} must survive the sync`)
      assert.equal(fs.readFileSync(target, 'utf8'), content)
    }
    // The live .env is not replaced by the repo template: apply only rewrote
    // the one tag key, everything else is byte-for-byte the operator's file.
    const envAfter = fs.readFileSync(file(stack, '.env'), 'utf8')
    assert.equal(
      envAfter,
      `${userEnvKey}=0.1.2\n${analyticsEnvKey}=0.1.1\nJWT_SECRET=test-only-secret-value-that-is-not-a-placeholder\n`
    )
    assert.equal(mode(file(stack, '.env')), 0o600)
  })

  // ---------------------------------------------------------------- smoke

  await test('--smoke-url GETs <origin>/health/live once after a successful apply', async () => {
    const stack = makeStack()
    const result = await run(stack, ['--smoke-url', `${smokeOrigin}/`, 'user-server=0.1.2'])
    assert.equal(result.status, 0, report(result))
    assert.deepEqual(smoke.hits, ['/health/live'])
    assert.match(result.stdout, new RegExp(`\\[smoke\\] GET ${escapeRegExp(smokeOrigin)}/health/live`))
    assert.ok(result.stdout.trimEnd().endsWith('DEPLOY_RUN_OK'), result.stdout)
  })

  await test('a failing smoke check fails the run without rolling back the deploy', async () => {
    const stack = makeStack()
    const hitsBefore = smoke.hits.length
    smoke.setStatus(503)
    const unhealthy = await run(stack, ['--smoke-url', smokeOrigin, 'user-server=0.1.2'])
    assert.equal(unhealthy.status, 1, report(unhealthy))
    assert.match(unhealthy.stderr, /public smoke check failed \(curl exit 0, HTTP 503\)/)
    assert.match(unhealthy.stderr, /Check DNS, the certificate and the host Nginx vhost/)
    assert.match(unhealthy.stderr, /never rolls back automatically/)
    assert.equal(smoke.hits.length, hitsBefore + 1, 'the smoke request must reach the target')
    // Negative gate: the apply succeeded before the smoke, and stays deployed.
    assert.match(unhealthy.stdout, /DEPLOYED user-server=0\.1\.2 previous=0\.1\.1/)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
    assert.ok(!unhealthy.stdout.includes('DEPLOY_RUN_OK'))
    assertKeyStagedAndRemoved(stack, unhealthy)

    // A port that was bound a moment ago and released is closed now.
    const closedPort = await new Promise((resolve, reject) => {
      const probe = net.createServer()
      probe.once('error', reject)
      probe.listen(0, host, () => {
        const { port: released } = probe.address()
        probe.close(() => resolve(released))
      })
    })
    smoke.setStatus(200)
    const refused = await run(stack, ['--smoke-url', `http://${host}:${closedPort}`, 'user-server=0.1.2'])
    assert.equal(refused.status, 1, report(refused))
    assert.match(refused.stderr, new RegExp(`public smoke check failed \\(curl exit 7, HTTP 000\\)`))
    assert.equal(smoke.hits.length, hitsBefore + 1, 'a refused connection must not reach the smoke server')
  })

  // -------------------------------------------------------- stage failures

  await test('an apply failure prints recovery guidance and still removes the staged key', async () => {
    const stack = makeStack()
    const result = await run(stack, ['user-server=0.1.2'], { STUB_FAIL_PULL_TAG: '0.1.2' })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /APPLY_EXIT=1/)
    assert.match(result.stderr, /RECOVERY: the remote apply holds .*\/\.deploy\.lock/)
    assert.match(result.stderr, new RegExp(`^to ${escapeRegExp(stack.dir)}/\\.deploy\\.log\\.`, 'm'))
    assert.match(result.stderr, /Re-run the workflow with dry_run/)
    assert.match(result.stderr, /old tag and skip_config_sync = true/)
    assert.deepEqual(
      transport(stack).map(line => (line.startsWith('ssh ') ? line.split(' ').slice(0, 5).join(' ') : 'rsync')),
      ['ssh bash -s -- preflight', 'ssh bash -s -- pre-sync', 'rsync', 'ssh bash -s -- apply']
    )
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assertKeyStagedAndRemoved(stack, result)
  })

  await test('a preflight failure stops before pre-sync, rsync and apply', async () => {
    const stack = makeStack()
    const result = await run(stack, ['user-server=0.1.2'], { STUB_FAIL_MANIFEST_TAG: '0.1.2' })
    assert.equal(result.status, 1, report(result))
    assert.match(result.stdout, /is not pullable from this host/)
    assert.deepEqual(transport(stack), [`ssh bash -s -- preflight ${stack.dir} user-server=0.1.2`])
    assert.ok(!result.stderr.includes('RECOVERY'), 'recovery guidance belongs to apply failures only')
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.1')
    assert.ok(!fs.existsSync(file(stack, '.rollback-prev')))
    assertKeyStagedAndRemoved(stack, result)
  })

  // ------------------------------------------------------------ validation

  await test('invalid input exits 2, names the variable, and never opens a connection', async () => {
    const scenarios = [
      { overrides: { VPS_SSH_KEY: undefined }, args: ['user-server=0.1.2'], error: /VPS_SSH_KEY is required/ },
      {
        overrides: { VPS_SSH_KEY: 'not a key' },
        args: ['user-server=0.1.2'],
        error: /VPS_SSH_KEY is not a usable passphrase-less private key/
      },
      { overrides: { VPS_HOST_KEY: undefined }, args: ['user-server=0.1.2'], error: /VPS_HOST_KEY is required/ },
      {
        overrides: { VPS_PORT: 'ssh' },
        args: ['user-server=0.1.2'],
        error: /VPS_PORT must be a TCP port number, got 'ssh'/
      },
      {
        overrides: { VPS_PORT: '99999999999999999999' },
        args: ['user-server=0.1.2'],
        error: /VPS_PORT must be a TCP port number, got '99999999999999999999'/
      },
      { overrides: { VPS_USER: 'Deploy User' }, args: ['user-server=0.1.2'], error: /VPS_USER is required/ },
      { overrides: { VPS_HOST: undefined }, args: ['user-server=0.1.2'], error: /VPS_HOST is required/ },
      {
        overrides: { VPS_DEPLOY_DIR: '/' },
        args: ['user-server=0.1.2'],
        error: /VPS_DEPLOY_DIR must be an absolute path/
      },
      {
        overrides: { VPS_DEPLOY_DIR: '/srv/../etc' },
        args: ['user-server=0.1.2'],
        error: /VPS_DEPLOY_DIR must be an absolute path/
      },
      {
        overrides: { VPS_DEPLOY_DIR: '/srv//mono-backend' },
        args: ['user-server=0.1.2'],
        error: /VPS_DEPLOY_DIR must be an absolute path/
      },
      {
        overrides: { VPS_DEPLOY_DIR: '/home/mono-deploy' },
        args: ['user-server=0.1.2'],
        error: /VPS_DEPLOY_DIR must not be a home directory, got '\/home\/mono-deploy'/
      },
      {
        overrides: { VPS_HOST_KEY: `10.0.0.1 ${knownHostsLine.split(' ').slice(1).join(' ')}` },
        args: ['user-server=0.1.2'],
        error: /VPS_HOST_KEY does not cover '\[127\.0\.0\.1\]:2222'/
      },
      {
        overrides: { VPS_HOST_KEY: `[${host}]:${port} ssh-ed25519 not-base64!` },
        args: ['user-server=0.1.2'],
        error: /VPS_HOST_KEY is not a known_hosts line/
      },
      { overrides: {}, args: ['user-server=latest'], error: /invalid SemVer tag in 'user-server=latest'/ },
      { overrides: {}, args: ['user-server'], error: /invalid spec 'user-server' \(expected <service>=<semver>\)/ },
      {
        overrides: {},
        args: ['user-server=0.1.2', 'user-server=0.1.3'],
        error: /duplicate spec for service 'user-server'/
      },
      { overrides: {}, args: [], error: /at least one <service>=<semver> spec is required/ },
      { overrides: {}, args: ['--nope', 'user-server=0.1.2'], error: /unknown option '--nope'/ },
      { overrides: {}, args: ['--smoke-url', 'https://api.example.com/v1'], error: /--smoke-url must be an origin/ },
      { overrides: {}, args: ['--smoke-url', 'https://*.example.com'], error: /--smoke-url must be an origin/ },
      { overrides: {}, args: ['--smoke-url'], error: /--smoke-url requires a value/ }
    ]
    for (const [index, scenario] of scenarios.entries()) {
      const stack = makeStack()
      const result = await run(stack, scenario.args, scenario.overrides)
      assert.equal(result.status, 2, `scenario ${index}: ${scenario.args.join(' ')}${report(result)}`)
      assert.match(result.stderr, scenario.error, `scenario ${index}`)
      assert.ok(!fs.existsSync(path.join(stack.state, 'transport.log')), `scenario ${index} must not use ssh or rsync`)
      assert.deepEqual(fs.readdirSync(stack.runnerTemp), [], `scenario ${index}: RUNNER_TEMP must be left empty`)
      assert.ok(!result.stderr.includes(privateKey.trim()), `scenario ${index}: key material must never be printed`)
      assert.ok(!fs.existsSync(file(stack, '.deploy.log')), `scenario ${index}: nothing may run remotely`)
    }
  })

  await test('a broken host key line for the target host is rejected even next to a valid one', async () => {
    const stack = makeStack()
    const broken = `  [${host}]:${port} ssh-ed25519 notbase64\n${knownHostsLine}\n`
    const rejected = await run(stack, ['user-server=0.1.2'], { VPS_HOST_KEY: broken })
    assert.equal(rejected.status, 2, report(rejected))
    assert.match(rejected.stderr, /does not decode to a valid public key/)
    assert.deepEqual(fs.readdirSync(stack.runnerTemp), [])
    assert.ok(
      !fs.existsSync(path.join(stack.state, 'transport.log')),
      'ssh must not be attempted with a broken host key'
    )

    const multi = makeStack()
    const accepted = await run(multi, ['user-server=0.1.2'], {
      VPS_HOST_KEY: `10.0.0.1 ssh-ed25519 BBBOtherHostKey\n${knownHostsLine}\n`
    })
    assert.equal(accepted.status, 0, report(accepted))
    assertKeyStagedAndRemoved(multi, accepted)
  })

  await test('CRLF private keys and ssh-keyscan indentation are normalized', async () => {
    const stack = makeStack()
    const result = await run(stack, ['user-server=0.1.2'], {
      VPS_SSH_KEY: privateKey.replace(/\n/g, '\r\n'),
      VPS_HOST_KEY: `  ${knownHostsLine}\r\n`
    })
    assert.equal(result.status, 0, report(result))
    assertKeyStagedAndRemoved(stack, result)
    assert.equal(readEnvValue(file(stack, '.env'), userEnvKey), '0.1.2')
    assert.ok(result.stdout.trimEnd().endsWith('DEPLOY_RUN_OK'), result.stdout)
  })

  // ------------------------------------------------------ step summary/logs

  await test('GITHUB_STEP_SUMMARY receives the stage table for success and failure', async () => {
    const okStack = makeStack()
    const okSummary = path.join(okStack.root, 'ok-summary.md')
    const ok = await run(okStack, ['user-server=0.1.2'], { GITHUB_STEP_SUMMARY: okSummary })
    assert.equal(ok.status, 0, report(ok))
    assert.equal(
      fs.readFileSync(okSummary, 'utf8'),
      [
        '## Deploy Backend',
        '',
        '| Stage | Result |',
        '| --- | --- |',
        '| validate | ok |',
        '| preflight | ok |',
        '| pre-sync | ok |',
        '| sync | ok |',
        '| apply | ok |',
        '| smoke | skipped |',
        ''
      ].join('\n')
    )

    const failedStack = makeStack()
    const failedSummary = path.join(failedStack.root, 'failed-summary.md')
    const failed = await run(failedStack, ['user-server=0.1.2'], {
      GITHUB_STEP_SUMMARY: failedSummary,
      STUB_FAIL_MANIFEST_TAG: '0.1.2'
    })
    assert.equal(failed.status, 1, report(failed))
    assert.equal(
      fs.readFileSync(failedSummary, 'utf8'),
      [
        '## Deploy Backend',
        '',
        '| Stage | Result |',
        '| --- | --- |',
        '| validate | ok |',
        '| preflight | failed |',
        ''
      ].join('\n')
    )

    const invalidStack = makeStack()
    const invalidSummary = path.join(invalidStack.root, 'invalid-summary.md')
    const invalid = await run(invalidStack, ['user-server=latest'], { GITHUB_STEP_SUMMARY: invalidSummary })
    assert.equal(invalid.status, 2, report(invalid))
    assert.match(fs.readFileSync(invalidSummary, 'utf8'), /\| validate \| failed \|\n$/)
  })

  await test('remote output cannot inject GitHub workflow commands', async () => {
    const stack = makeStack()
    const injected = '::error::injected by remote output'
    const result = await run(stack, ['user-server=0.1.2'], { STUB_DOCKER_VERSION_NOTE: injected })
    assert.equal(result.status, 0, report(result))
    // Negative gate: the remote line really travelled back, only neutralized.
    assert.ok(result.stdout.includes(`\\${injected}`), result.stdout)
    assert.doesNotMatch(result.stdout, /^::/m)
  })

  process.stdout.write(`${RELATIVE}: ${passed} cases\n${RELATIVE}: all assertions passed\n`)
} finally {
  servers.close()
  smoke.close()
  fs.rmSync(sandbox, { recursive: true, force: true })
}
