// cspell:ignore AAAAC AAAAI
// Behavior tests for deploy/scripts/bootstrap-host.sh. The root-only account
// tools (useradd/usermod/runuser/getent/id/chown/sshd/ssh-keyscan) are stubbed
// against a passwd/groups pair in a sandbox, so the argument guards, the
// idempotency contract, file ownership/mode calls and the generated .env can
// be verified without root. Real sudo execution lives in the CI dry-run job.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { readEnvValue, writeBootstrapStubs } from './deploy-test-stubs.mjs'

const RELATIVE = 'deploy/scripts/bootstrap-host.test.mjs'
const repoRoot = path.resolve(import.meta.dirname, '../..')
const script = path.join(repoRoot, 'deploy', 'scripts', 'bootstrap-host.sh')
// The bootstrap rejects deploy dirs under /tmp; keep the sandbox in the home
// directory so the fixture paths stay acceptable on Linux runners too.
const sandbox = fs.mkdtempSync(path.join(os.homedir(), '.mono-bootstrap-test-'))
const deployUser = 'mono-deploy'
const publicIp = '203.0.113.10'

function findTool(name) {
  for (const entry of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(entry, name)
    if (entry && fs.existsSync(candidate)) return candidate
  }
  throw new Error(`tool not found on PATH: ${name}`)
}

function lines(target) {
  return fs.existsSync(target) ? fs.readFileSync(target, 'utf8').split('\n').filter(Boolean) : []
}

function mode(target) {
  return fs.statSync(target).mode & 0o777
}

let caseCounter = 0
// `accounts` seeds the passwd/groups pair: [{ name, uid, groups }].
function makeStack({ accounts = [] } = {}) {
  const root = path.join(sandbox, `case-${++caseCounter}`)
  const state = path.join(root, 'state')
  const homeRoot = path.join(root, 'home')
  const metadata = path.join(root, 'metadata')
  const dir = path.join(root, 'srv', 'mono-backend')
  for (const sub of [state, homeRoot, metadata]) fs.mkdirSync(sub, { recursive: true })
  fs.writeFileSync(
    path.join(state, 'passwd'),
    [
      'root:x:0:0:root:/root:/bin/bash',
      ...accounts.map(a => `${a.name}:x:${a.uid}:${a.uid}::${homeRoot}/${a.name}:/bin/bash`)
    ].join('\n') + '\n'
  )
  fs.writeFileSync(
    path.join(state, 'groups'),
    accounts.map(a => `${a.name}:${(a.groups ?? []).join(' ')}`).join('\n') + (accounts.length ? '\n' : '')
  )
  for (const account of accounts) fs.mkdirSync(path.join(homeRoot, account.name), { recursive: true })
  return { root, state, homeRoot, metadata, dir }
}

function env(stack, overrides = {}) {
  const result = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    HOME: path.join(stack.root, 'home', 'root'),
    STUB_STATE_DIR: stack.state,
    STUB_HOME_ROOT: stack.homeRoot,
    STUB_METADATA_DIR: stack.metadata,
    STUB_DOCKER_GROUP: '1',
    ...stubEnv,
    ...overrides
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) delete result[name]
  }
  return result
}

function args(stack, extra = [], { dir = stack.dir, user = deployUser } = {}) {
  return [
    '--deploy-user',
    user,
    '--deploy-dir',
    dir,
    '--ssh-public-key-file',
    pubkeyFile,
    '--user-server-tag',
    '0.1.2',
    '--analytics-server-tag',
    '0.1.3',
    '--cors-allowed-origins',
    'https://app.example.com,https://www.example.com',
    '--public-ip',
    publicIp,
    ...extra
  ]
}

function run(stack, argv, overrides = {}) {
  return new Promise(resolve => {
    const child = spawn('bash', [script, ...argv], { env: env(stack, overrides), stdio: ['ignore', 'pipe', 'pipe'] })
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

function report(result) {
  return `\n--- exit ${result.status} ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
}

const home = (stack, user = deployUser) => path.join(stack.homeRoot, user)
const file = (stack, ...names) => path.join(stack.dir, ...names)
const bootstrapCalls = stack => lines(path.join(stack.state, 'bootstrap.log'))
// The uid the fake account tools assigned (chown is a no-op stub, so tests feed
// it back through the ls stub on re-runs).
const uidOf = (stack, user) =>
  lines(path.join(stack.state, 'passwd'))
    .find(line => line.startsWith(`${user}:`))
    ?.split(':')[3]
const chownCalls = stack => lines(path.join(stack.state, 'chown.log'))
const dockerCalls = stack => lines(path.join(stack.state, 'docker.log'))

// Negative gate for every rejection path: not a single account, ownership or
// project mutation happened.
function assertNothingChanged(stack, { dirExists = false, existingSsh = false } = {}) {
  assert.ok(!fs.existsSync(path.join(stack.state, 'bootstrap.log')), 'useradd/usermod/runuser must not run')
  assert.ok(!fs.existsSync(path.join(stack.state, 'chown.log')), 'chown must not run')
  // The read-only `docker compose version` capability probe is allowed; nothing else.
  assert.deepEqual(
    dockerCalls(stack).filter(call => !call.startsWith('compose version')),
    [],
    'no compose project command may run'
  )
  if (!existingSsh) assert.ok(!fs.existsSync(path.join(home(stack), '.ssh')), 'no authorized_keys may be installed')
  if (!dirExists) assert.ok(!fs.existsSync(stack.dir), 'the deploy directory must not be created')
}

let bin
let stubEnv
let pubkeyFile
let pubkeyLine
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
  bin = path.join(sandbox, 'bin')
  stubEnv = writeBootstrapStubs(bin, { realCurl: findTool('curl'), realLs: findTool('ls') })
  const keyPair = path.join(sandbox, 'keys', 'deploy')
  fs.mkdirSync(path.dirname(keyPair), { recursive: true })
  const keygen = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'mono-deploy ci', '-f', keyPair], {
    stdio: 'ignore'
  })
  assert.equal(keygen.status, 0, 'ssh-keygen failed')
  pubkeyFile = `${keyPair}.pub`
  pubkeyLine = fs.readFileSync(pubkeyFile, 'utf8').trim()

  // ------------------------------------------------------------ happy path

  await test('first run creates the account, installs a restrict key, the project files and a secret .env', async () => {
    const stack = makeStack()
    const result = await run(stack, args(stack))
    assert.equal(result.status, 0, report(result))

    assert.deepEqual(bootstrapCalls(stack), [
      'useradd -m -s /bin/bash mono-deploy',
      'usermod -p * mono-deploy',
      'usermod -aG docker mono-deploy',
      `runuser docker compose --project-directory ${stack.dir} config -q`,
      `runuser docker compose --project-directory ${stack.dir} pull user-server analytics-server`
    ])
    assert.ok(fs.existsSync(home(stack)), 'the account home must exist')

    const sshDir = path.join(home(stack), '.ssh')
    const authKeys = path.join(sshDir, 'authorized_keys')
    assert.equal(mode(sshDir), 0o700)
    assert.equal(mode(authKeys), 0o600)
    assert.equal(fs.readFileSync(authKeys, 'utf8'), `restrict ${pubkeyLine}\n`)
    // Ownership is set on the temp file before the rename, so the final path
    // never exists with a foreign owner.
    assert.ok(
      chownCalls(stack).some(call =>
        /^chown mono-deploy:group-mono-deploy .*\/\.authorized_keys\.tmp\.[A-Za-z0-9]+$/.test(call)
      ),
      chownCalls(stack).join('\n')
    )

    assert.equal(mode(stack.dir), 0o750)
    assert.equal(mode(file(stack, 'compose.yaml')), 0o644)
    assert.equal(
      fs.readFileSync(file(stack, 'compose.yaml'), 'utf8'),
      fs.readFileSync(path.join(repoRoot, 'deploy', 'compose.yaml'), 'utf8')
    )
    assert.equal(mode(file(stack, '.env')), 0o600)
    assert.ok(
      chownCalls(stack).some(call => /^chown mono-deploy:group-mono-deploy .*\/\.env\.tmp\.[A-Za-z0-9]+$/.test(call)),
      chownCalls(stack).join('\n')
    )
    assert.ok(chownCalls(stack).includes(`chown mono-deploy:group-mono-deploy ${file(stack, '.env')}`))
    for (const entry of fs.readdirSync(stack.dir)) {
      assert.ok(
        !entry.startsWith('.env.tmp.') && !entry.startsWith('.compose.yaml.tmp.'),
        `temporary file left behind: ${entry}`
      )
    }
    assert.ok(!fs.existsSync(file(stack, '.env.example')), 'only compose.yaml may be copied from the deploy tree')

    const envFile = file(stack, '.env')
    const password = readEnvValue(envFile, 'POSTGRES_PASSWORD')
    const jwt = readEnvValue(envFile, 'JWT_SECRET')
    const grpc = readEnvValue(envFile, 'GRPC_INTERNAL_TOKEN')
    assert.match(password, /^[0-9a-f]{48}$/)
    assert.match(jwt, /^[0-9a-f]{64}$/)
    assert.match(grpc, /^[0-9a-f]{64}$/)
    assert.notEqual(jwt, grpc, 'JWT_SECRET and GRPC_INTERNAL_TOKEN must be generated separately')
    assert.equal(
      readEnvValue(envFile, 'DATABASE_URL'),
      `postgres://user_server:${password}@postgres:5432/user_server?sslmode=disable`
    )
    assert.equal(readEnvValue(envFile, 'USER_SERVER_IMAGE_TAG'), '0.1.2')
    assert.equal(readEnvValue(envFile, 'ANALYTICS_SERVER_IMAGE_TAG'), '0.1.3')
    assert.equal(readEnvValue(envFile, 'CORS_ALLOWED_ORIGINS'), 'https://app.example.com,https://www.example.com')
    assert.equal(readEnvValue(envFile, 'COMPOSE_PROFILES'), 'local-db', 'untouched template keys must be preserved')
    assert.doesNotMatch(fs.readFileSync(envFile, 'utf8'), /replace-with-/)

    // Secrets never leave the file: not in the log, not in the follow-up steps.
    for (const secret of [password, jwt, grpc]) {
      assert.ok(!result.stdout.includes(secret), 'a generated secret was printed to stdout')
      assert.ok(!result.stderr.includes(secret), 'a generated secret was printed to stderr')
    }
    assert.match(
      result.stdout,
      new RegExp(`^       ${publicIp} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIstubhostkeyed25519$`, 'm')
    )
    assert.doesNotMatch(
      result.stdout,
      /^ {7}.*127\.0\.0\.1.*SSH-2\.0/m,
      'ssh-keyscan banner lines must not become host key lines'
    )
    assert.match(result.stdout, /VPS_DEPLOY_DIR=/)
    assert.match(result.stdout, /create 'production' FIRST/)
    assert.match(result.stdout, /--key-type rsa --rsa-key-size 2048/)
  })

  await test('a second run is idempotent: .env and the key line are kept, nothing is duplicated', async () => {
    const stack = makeStack()
    assert.equal((await run(stack, args(stack))).status, 0)
    const envBefore = fs.readFileSync(file(stack, '.env'))
    const authKeys = path.join(home(stack), '.ssh', 'authorized_keys')
    const otherKey = 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQDPotherkey operator@laptop'
    fs.writeFileSync(authKeys, `restrict ${pubkeyLine}\n${otherKey}\n`)
    const before = fs.readFileSync(authKeys, 'utf8')
    // Hand-edited operator values in .env survive as well.
    const edited = envBefore.toString().replace('USER_SERVER_LOG_LEVEL=info', 'USER_SERVER_LOG_LEVEL=debug')
    fs.writeFileSync(file(stack, '.env'), edited)

    const result = await run(stack, args(stack, ['--no-pull']), { STUB_DIR_OWNER_UID: uidOf(stack, deployUser) })
    assert.equal(result.status, 0, report(result))
    assert.equal(fs.readFileSync(file(stack, '.env'), 'utf8'), edited)
    assert.match(result.stdout, /already exists; keeping it/)
    assert.equal(
      bootstrapCalls(stack).filter(call => call.startsWith('useradd')).length,
      1,
      'the account must not be created twice'
    )
    assert.equal(
      dockerCalls(stack).filter(call => call.includes(' pull ')).length,
      1,
      '--no-pull must skip the image pull on the second run'
    )
    assert.deepEqual(lines(authKeys), [`restrict ${pubkeyLine}`, otherKey])
    assert.equal(fs.readFileSync(authKeys, 'utf8'), before)
    assert.equal(mode(file(stack, '.env')), 0o600)
  })

  await test('an existing unrestricted line for the same key is replaced; other keys are kept', async () => {
    const stack = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
    const authKeys = path.join(home(stack), '.ssh', 'authorized_keys')
    const otherKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherOperatorKey operator@laptop'
    fs.mkdirSync(path.dirname(authKeys), { recursive: true })
    fs.writeFileSync(authKeys, `${pubkeyLine}\n${otherKey}\n`)
    const result = await run(stack, args(stack))
    assert.equal(result.status, 0, report(result))
    assert.deepEqual(lines(authKeys), [`restrict ${pubkeyLine}`, otherKey])
    assert.match(result.stderr, /replacing the existing authorized_keys line for this key with 'restrict'/)
    assert.deepEqual(
      bootstrapCalls(stack).filter(call => /^(useradd|usermod -p)/.test(call)),
      [],
      'an existing account is reused as is'
    )
    assert.ok(bootstrapCalls(stack).includes('usermod -aG docker mono-deploy'))
  })

  await test('a key already bound to a forced command is refused before any change', async () => {
    for (const options of ['command="/usr/bin/locked-shell"', 'restrict,command="/usr/bin/locked-shell"']) {
      const stack = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
      const authKeys = path.join(home(stack), '.ssh', 'authorized_keys')
      fs.mkdirSync(path.dirname(authKeys), { recursive: true })
      fs.writeFileSync(authKeys, `${options} ${pubkeyLine}\n`)
      const result = await run(stack, args(stack))
      assert.equal(result.status, 1, `${options}: ${report(result)}`)
      assert.match(result.stderr, /already maps this key to a forced command/)
      assert.equal(fs.readFileSync(authKeys, 'utf8'), `${options} ${pubkeyLine}\n`)
      assert.ok(!fs.existsSync(file(stack, '.env')), 'the project must not be created after the refusal')
      assertNothingChanged(stack, { existingSsh: true })
    }
  })

  await test('an existing restrict line with extra options is kept unchanged', async () => {
    const stack = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
    const authKeys = path.join(home(stack), '.ssh', 'authorized_keys')
    const restrictedLine = `restrict,from="10.0.0.1" ${pubkeyLine}`
    const otherKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherOperatorKey operator@laptop'
    fs.mkdirSync(path.dirname(authKeys), { recursive: true })
    fs.writeFileSync(authKeys, `${otherKey}\n${restrictedLine}\n`)
    const result = await run(stack, args(stack))
    assert.equal(result.status, 0, report(result))
    assert.deepEqual(lines(authKeys), [otherKey, restrictedLine])
    assert.match(result.stdout, /already restricts this key/)

    const withComma = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
    const commaKeys = path.join(home(withComma), '.ssh', 'authorized_keys')
    const commaLine = `restrict,from="10.0.0.1, 10.0.0.2" ${pubkeyLine}`
    fs.mkdirSync(path.dirname(commaKeys), { recursive: true })
    fs.writeFileSync(commaKeys, `${commaLine}\n`)
    const commaResult = await run(withComma, args(withComma))
    assert.equal(commaResult.status, 0, report(commaResult))
    assert.deepEqual(lines(commaKeys), [commaLine], 'a quoted comma option must be kept byte for byte')
    assert.match(commaResult.stdout, /already restricts this key/)
  })

  await test('existing options are preserved and duplicate key lines collapse into one restricted line', async () => {
    const otherKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherOperatorKey operator@laptop'
    const cases = [
      {
        input: `from="10.0.0.1" ${pubkeyLine}\n${otherKey}\n`,
        expected: [`restrict,from="10.0.0.1" ${pubkeyLine}`, otherKey],
        warning: /replacing the existing authorized_keys line for this key with 'restrict,from="10\.0\.0\.1"'/
      },
      {
        input: `${pubkeyLine}\n${otherKey}\n`,
        expected: [`restrict ${pubkeyLine}`, otherKey],
        warning: /replacing the existing authorized_keys line for this key with 'restrict'/
      },
      {
        input: `restrict ${pubkeyLine}\n${pubkeyLine}\n${otherKey}\n`,
        expected: [`restrict ${pubkeyLine}`, otherKey],
        warning: /collapsing 2 authorized_keys lines for this key into one 'restrict' line/
      },
      {
        input: `${pubkeyLine}\nfrom="10.0.0.1" ${pubkeyLine}\n${otherKey}\n`,
        expected: [`restrict,from="10.0.0.1" ${pubkeyLine}`, otherKey],
        warning: /collapsing 2 authorized_keys lines for this key into one 'restrict,from="10\.0\.0\.1"' line/
      },
      {
        input: `environment="A=1, B=2" ${pubkeyLine}\n${otherKey}\n`,
        expected: [`restrict,environment="A=1, B=2" ${pubkeyLine}`, otherKey],
        warning: /replacing the existing authorized_keys line for this key with 'restrict,environment="A=1, B=2"'/
      }
    ]
    for (const [index, scenario] of cases.entries()) {
      const stack = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
      const authKeys = path.join(home(stack), '.ssh', 'authorized_keys')
      fs.mkdirSync(path.dirname(authKeys), { recursive: true })
      fs.writeFileSync(authKeys, scenario.input)
      const result = await run(stack, args(stack))
      assert.equal(result.status, 0, `case ${index}: ${report(result)}`)
      assert.deepEqual(lines(authKeys), scenario.expected, `case ${index}: ${report(result)}`)
      assert.match(result.stderr, scenario.warning, `case ${index}`)
    }
  })

  // ----------------------------------------------------------- .env safety

  await test('an existing .env with template values fails closed and names only the keys', async () => {
    const cases = [
      {
        content:
          'USER_SERVER_IMAGE_TAG=0.1.1\nJWT_SECRET=replace-with-at-least-32-byte-random-jwt-secret\nDATABASE_URL=postgres://u:replace-with-openssl-rand-hex-24@postgres:5432/u\n',
        keys: 'JWT_SECRET DATABASE_URL'
      },
      // Compose's dotenv parser accepts leading whitespace, `export ` and `:`.
      {
        content:
          '  JWT_SECRET=replace-with-x\nexport GRPC_INTERNAL_TOKEN=replace-with-y\nDATABASE_URL: replace-with-z\n',
        keys: 'JWT_SECRET GRPC_INTERNAL_TOKEN DATABASE_URL'
      }
    ]
    for (const [index, scenario] of cases.entries()) {
      const stack = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
      fs.mkdirSync(stack.dir, { recursive: true })
      const envFile = file(stack, '.env')
      fs.writeFileSync(envFile, scenario.content)
      const result = await run(stack, args(stack), { STUB_DIR_OWNER_UID: '1001' })
      assert.equal(result.status, 1, `case ${index}: ${report(result)}`)
      assert.ok(
        result.stderr.includes(`still carries template values ('replace-with-') for: ${scenario.keys}`),
        `case ${index}: ${result.stderr}`
      )
      assert.ok(!/replace-with-[a-z]/.test(result.stderr), 'only key names may be printed')
      assert.equal(fs.readFileSync(envFile, 'utf8'), scenario.content)
      assert.equal(mode(envFile), 0o600)
    }
  })

  // --------------------------------------------------------------- guards

  await test('invalid arguments exit 2 before any change', async () => {
    const scenarios = [
      { argv: () => [], error: /--deploy-user is required/ },
      { argv: stack => args(stack).slice(2), error: /--deploy-user is required/ },
      { argv: stack => args(stack, [], { user: 'Root' }), error: /--deploy-user must match/ },
      { argv: stack => args(stack, [], { user: 'root' }), error: /must not be root/ },
      { argv: stack => args(stack, [], { dir: '/' }), error: /--deploy-dir must be an absolute path/ },
      { argv: stack => args(stack, [], { dir: 'srv/mono-backend' }), error: /--deploy-dir must be an absolute path/ },
      { argv: stack => args(stack, [], { dir: '/srv/../etc' }), error: /--deploy-dir must be an absolute path/ },
      { argv: stack => args(stack, [], { dir: '/etc/mono-backend' }), error: /must not live under \/etc/ },
      { argv: stack => args(stack, [], { dir: '/tmp/mono-backend' }), error: /must not live under \/tmp/ },
      { argv: stack => args(stack, [], { dir: '/var/tmp/mono-backend' }), error: /must not live under \/var\/tmp/ },
      {
        argv: stack => args(stack, [], { dir: path.join(stack.homeRoot, 'admin') }),
        error: /must not be a home directory/
      },
      {
        argv: stack => args(stack, [], { dir: `${path.join(stack.homeRoot, 'admin')}//` }),
        error: /must not be a home directory/
      },
      {
        argv: stack => args(stack, ['--user-server-tag', 'latest']),
        error: /--user-server-tag must be a SemVer release tag/
      },
      {
        argv: stack => args(stack, ['--cors-allowed-origins', 'https://*.example.com']),
        error: /--cors-allowed-origins entries must look like/
      },
      {
        argv: stack => args(stack, ['--cors-allowed-origins', 'https://app.example.com/path']),
        error: /--cors-allowed-origins entries must look like/
      },
      { argv: stack => args(stack, ['--ssh-port', 'ssh']), error: /--ssh-port must be a TCP port/ },
      {
        argv: stack => args(stack, ['--ssh-port', '99999999999999999999']),
        error: /--ssh-port must be a TCP port/
      },
      { argv: stack => args(stack, ['--public-ip', 'example.com']), error: /--public-ip must be an IPv4 address/ },
      { argv: stack => args(stack, ['--bogus']), error: /unknown argument '--bogus'/ },
      { argv: stack => args(stack, ['--deploy-dir']), error: /--deploy-dir requires a value/ }
    ]
    for (const [index, scenario] of scenarios.entries()) {
      const stack = makeStack({ accounts: [{ name: 'admin', uid: 1000 }] })
      const argv = scenario.argv(stack)
      const result = await run(stack, argv)
      assert.equal(result.status, 2, `scenario ${index}: ${argv.join(' ')}${report(result)}`)
      assert.match(result.stderr, scenario.error, `scenario ${index}`)
      assertNothingChanged(stack)
    }
  })

  await test('a public key file with options, two lines or junk is rejected', async () => {
    const variants = [
      `command="x" ${pubkeyLine}`,
      `${pubkeyLine}\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAnotherKey second`,
      `ssh-ed25519 not-base64!`
    ]
    for (const [index, content] of variants.entries()) {
      const stack = makeStack()
      const badKey = path.join(stack.root, 'bad.pub')
      fs.writeFileSync(badKey, `${content}\n`)
      const result = await run(stack, args(stack, ['--ssh-public-key-file', badKey]))
      assert.equal(result.status, 2, `variant ${index}${report(result)}`)
      assertNothingChanged(stack)
    }
    const missing = makeStack()
    const notThere = await run(missing, args(missing, ['--ssh-public-key-file', path.join(missing.root, 'nope.pub')]))
    assert.equal(notThere.status, 2, report(notThere))
    assert.match(notThere.stderr, /does not exist/)
  })

  await test('privileged or system accounts are never turned into the deploy user', async () => {
    const privileged = makeStack({ accounts: [{ name: deployUser, uid: 1000, groups: ['sudo', 'docker'] }] })
    const refused = await run(privileged, args(privileged))
    assert.equal(refused.status, 1, report(refused))
    assert.match(refused.stderr, /privileged group 'sudo'/)
    assertNothingChanged(privileged)

    const system = makeStack({ accounts: [{ name: 'svc', uid: 999 }] })
    const tooLow = await run(system, args(system, [], { user: 'svc' }))
    assert.equal(tooLow.status, 1, report(tooLow))
    assert.match(tooLow.stderr, /uid '999'/)
    assertNothingChanged(system)
  })

  await test('OS Login enabled at instance or project level blocks the bootstrap; instance FALSE wins', async () => {
    const instance = makeStack()
    fs.writeFileSync(path.join(instance.metadata, 'instance__attributes__enable-oslogin'), 'TRUE\n')
    const blockedInstance = await run(instance, args(instance))
    assert.equal(blockedInstance.status, 1, report(blockedInstance))
    assert.match(blockedInstance.stderr, /OS Login is enabled/)
    assertNothingChanged(instance)

    const project = makeStack()
    fs.writeFileSync(path.join(project.metadata, 'project__attributes__enable-oslogin'), 'true\n')
    const blockedProject = await run(project, args(project))
    assert.equal(blockedProject.status, 1, report(blockedProject))
    assertNothingChanged(project)

    const overridden = makeStack()
    fs.writeFileSync(path.join(overridden.metadata, 'project__attributes__enable-oslogin'), 'true\n')
    fs.writeFileSync(path.join(overridden.metadata, 'instance__attributes__enable-oslogin'), 'FALSE\n')
    const allowed = await run(overridden, args(overridden))
    assert.equal(allowed.status, 0, report(allowed))
    assert.ok(fs.existsSync(file(overridden, '.env')))
  })

  await test('an existing deploy directory is taken over only when empty or already owned by the deploy user', async () => {
    const foreign = makeStack()
    fs.mkdirSync(foreign.dir, { recursive: true })
    fs.writeFileSync(path.join(foreign.dir, 'someone-elses-file'), 'x')
    const refused = await run(foreign, args(foreign), { STUB_DIR_OWNER_UID: '4242' })
    assert.equal(refused.status, 1, report(refused))
    assert.match(refused.stderr, /owned by uid '4242', not by mono-deploy; refusing to take over/)
    assert.equal(fs.readFileSync(path.join(foreign.dir, 'someone-elses-file'), 'utf8'), 'x')
    assert.deepEqual(fs.readdirSync(foreign.dir), ['someone-elses-file'])
    assertNothingChanged(foreign, { dirExists: true })

    const empty = makeStack()
    fs.mkdirSync(empty.dir, { recursive: true })
    assert.equal((await run(empty, args(empty))).status, 0)
    assert.ok(fs.existsSync(file(empty, '.env')))

    const own = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
    fs.mkdirSync(own.dir, { recursive: true })
    fs.writeFileSync(path.join(own.dir, 'operator-note.txt'), 'keep')
    assert.equal((await run(own, args(own), { STUB_DIR_OWNER_UID: '1001' })).status, 0)
    assert.equal(fs.readFileSync(path.join(own.dir, 'operator-note.txt'), 'utf8'), 'keep')
    assert.ok(fs.existsSync(file(own, '.env')))
  })

  await test('a symlinked deploy directory is rejected instead of being chmod-ed through', async () => {
    const stack = makeStack({ accounts: [{ name: deployUser, uid: 1001 }] })
    const target = path.join(stack.root, 'real-target')
    fs.mkdirSync(target)
    fs.mkdirSync(path.dirname(stack.dir), { recursive: true })
    fs.symlinkSync(target, stack.dir)
    const result = await run(stack, args(stack), { STUB_DIR_OWNER_UID: '1001' })
    assert.equal(result.status, 2, report(result))
    assert.match(result.stderr, /must be a real directory, not a symlink/)
    assert.ok(!fs.existsSync(file(stack, '.env')))
    assert.deepEqual(fs.readdirSync(target), [], 'the symlink target must stay untouched')
  })

  await test('a non-root invocation and a missing docker group stop before any change', async () => {
    const notRoot = makeStack()
    const unprivileged = await run(notRoot, args(notRoot), { STUB_ID_U: '1000' })
    assert.equal(unprivileged.status, 1, report(unprivileged))
    assert.match(unprivileged.stderr, /must run as root/)
    assertNothingChanged(notRoot)

    const noDocker = makeStack()
    const noGroup = await run(noDocker, args(noDocker), { STUB_DOCKER_GROUP: '0' })
    assert.equal(noGroup.status, 1, report(noGroup))
    assert.match(noGroup.stderr, /'docker' group does not exist/)
    assertNothingChanged(noDocker)
  })

  // ---------------------------------------------------------- sshd audit

  await test('the sshd audit only warns: a restrictive AllowUsers is reported, never rewritten', async () => {
    const stack = makeStack()
    const config = [
      'pubkeyauthentication yes',
      'authorizedkeysfile .ssh/authorized_keys .ssh/authorized_keys2',
      'allowusers someoneelse'
    ]
    const result = await run(stack, args(stack), { STUB_SSHD_T: config.join('\n') })
    assert.equal(result.status, 0, report(result))
    assert.match(result.stderr, /AllowUsers does not include mono-deploy/)
    assert.ok(fs.existsSync(file(stack, '.env')), 'the audit must not stop the bootstrap')
    assert.deepEqual(
      bootstrapCalls(stack).filter(call => /sshd/.test(call)),
      []
    )
  })

  await test('--ssh-port formats the host key line as [ip]:port and trims ssh-keyscan indentation', async () => {
    const stack = makeStack()
    const result = await run(stack, args(stack, ['--ssh-port', '2222', '--no-pull']))
    assert.equal(result.status, 0, report(result))
    assert.match(
      result.stdout,
      new RegExp(`^       \\[${publicIp}\\]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIstubhostkeyed25519$`, 'm')
    )
    assert.match(result.stdout, /VPS_PORT=2222/)
    assert.ok(!/^ +\[?127\.0\.0\.1/m.test(result.stdout), 'loopback names must be rewritten to the public IP')
  })

  process.stdout.write(`${RELATIVE}: ${passed} cases\n${RELATIVE}: all assertions passed\n`)
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true })
}
