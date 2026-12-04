import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'user-server-proto-'))
const generatedRoot = path.join(tempRoot, 'internal/gen')

try {
  const result = spawnSync(
    'mise',
    ['exec', '--', 'go', 'run', 'github.com/bufbuild/buf/cmd/buf@v1.58.0', 'generate', '-o', tempRoot],
    { cwd: appDir, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  )
  if (result.error) throw result.error
  if (result.status !== 0) {
    process.stderr.write(result.stderr)
    process.exitCode = result.status ?? 1
  } else {
    const expected = await listFiles(generatedRoot)
    const committed = await listFiles(path.join(appDir, 'internal/gen'))
    const differences = []
    for (const relativePath of new Set([...expected, ...committed])) {
      const expectedPath = path.join(generatedRoot, relativePath)
      const committedPath = path.join(appDir, 'internal/gen', relativePath)
      let expectedContent
      let committedContent
      try {
        expectedContent = await readFile(expectedPath)
      } catch {
        expectedContent = undefined
      }
      try {
        committedContent = await readFile(committedPath)
      } catch {
        committedContent = undefined
      }
      if (!expectedContent || !committedContent || !expectedContent.equals(committedContent)) {
        differences.push(relativePath)
      }
    }
    assert.equal(
      differences.length,
      0,
      `generated protobuf bindings are stale; run pnpm exec turbo run generate:proto --filter=@greypan/user-server\n${differences.join('\n')}`
    )
    process.stdout.write('apps/user-server: generated Proto bindings are current\n')
  }
} finally {
  await rm(tempRoot, { recursive: true, force: true })
}

async function listFiles(root, prefix = '') {
  let entries
  try {
    entries = await readdir(path.join(root, prefix), { withFileTypes: true })
  } catch {
    return []
  }
  const files = []
  for (const entry of entries) {
    const relativePath = path.join(prefix, entry.name)
    if (entry.isDirectory()) files.push(...(await listFiles(root, relativePath)))
    else files.push(relativePath)
  }
  return files.sort((left, right) => left.localeCompare(right))
}
