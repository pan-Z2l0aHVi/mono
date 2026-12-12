import assert from 'node:assert/strict'

import { describe, it } from 'vite-plus/test'

import { execAsync, runConcurrent } from '../concurrent'

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms)
  })
}

describe('runConcurrent', () => {
  it('enforces bounded concurrency and preserves deterministic input order', async () => {
    assert.deepEqual(await runConcurrent([], async value => value, { concurrency: 2 }), [])

    let inFlight = 0
    let maxInFlight = 0
    const delays = [60, 10, 50, 15, 40, 5]
    const results = await runConcurrent(
      delays,
      async (ms, index) => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await delay(ms)
        inFlight -= 1
        return `item-${index}`
      },
      { concurrency: 2 }
    )

    assert.equal(maxInFlight, 2)
    assert.deepEqual(results, ['item-0', 'item-1', 'item-2', 'item-3', 'item-4', 'item-5'])

    let serialInFlight = 0
    let serialMaxInFlight = 0
    await runConcurrent(
      [15, 15, 15],
      async ms => {
        serialInFlight += 1
        serialMaxInFlight = Math.max(serialMaxInFlight, serialInFlight)
        await delay(ms)
        serialInFlight -= 1
      },
      { concurrency: 1 }
    )
    assert.equal(serialMaxInFlight, 1)
  })

  it('waits for already-started in-flight workers to settle before rejecting', async () => {
    let siblingSettled = false
    const started: number[] = []

    await assert.rejects(
      runConcurrent(
        [0, 1, 2],
        async item => {
          started.push(item)
          if (item === 0) {
            await delay(15)
            throw new Error('worker-0 boom')
          }
          if (item === 1) {
            await delay(120)
            siblingSettled = true
            return 'ok-1'
          }
          return 'ok-2'
        },
        { concurrency: 2 }
      ),
      /worker-0 boom/
    )

    assert.equal(siblingSettled, true)
    assert.ok(started.includes(0) && started.includes(1))
  })
})

describe('execAsync', () => {
  it('settles on timeout even when a SIGTERM-ignoring detached grandchild keeps stdio pipes open', async () => {
    const grandchildScript = "process.on('SIGTERM', () => {}); setTimeout(() => process.exit(0), 5000);"
    const stubbornScript = [
      "const { spawn } = require('node:child_process');",
      "process.on('SIGTERM', () => {});",
      `const grandchild = spawn(process.execPath, ['-e', ${JSON.stringify(grandchildScript)}], { stdio: 'inherit', detached: true });`,
      "grandchild.on('error', () => {});",
      'grandchild.unref();',
      'setInterval(() => {}, 1000);'
    ].join(' ')

    const start = performance.now()
    const result = await execAsync(process.execPath, ['-e', stubbornScript], {
      timeout: 100,
      forceKillDelayMs: 150
    })
    const elapsedMs = performance.now() - start

    assert.equal(result.ok, false)
    assert.equal(result.status, undefined)
    assert.match(result.stderr ?? '', /\[timeout after 100ms/)
    // 孙进程脱离进程组且自身 5000ms 才退出；必须在 forceKillDelayMs 量级内收敛，证明管道销毁生效。
    assert.ok(
      elapsedMs < 2_500,
      `expected timeout to settle before detached grandchild exits, got ${Math.round(elapsedMs)}ms`
    )
  })
})
