import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import {
  buildTurboTestArgs,
  classifyChangedFiles,
  parsePrePushLines,
  shouldCheckCodeblocks
} from './check-pre-push.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../..')
const scriptPath = path.join(import.meta.dirname, 'check-pre-push.mjs')

{
  const stdin = [
    'refs/heads/feat/demo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa refs/heads/feat/demo 0000000000000000000000000000000000000000',
    '(delete) 0000000000000000000000000000000000000000 refs/heads/old-branch bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    'refs/tags/v1.0.0 cccccccccccccccccccccccccccccccccccccccc refs/tags/v1.0.0 0000000000000000000000000000000000000000'
  ].join('\n')
  const parsed = parsePrePushLines(stdin)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].localRef, 'refs/heads/feat/demo')
}

// CLI fail-closed on empty/malformed stdin, while allowing valid remote branch deletion
{
  const emptyRes = spawnSync(process.execPath, [scriptPath, 'origin'], {
    cwd: repoRoot,
    input: '',
    encoding: 'utf8'
  })
  assert.equal(emptyRes.status, 1)
  assert.match(emptyRes.stderr, /empty stdin/)

  const invalidRes = spawnSync(process.execPath, [scriptPath, 'origin'], {
    cwd: repoRoot,
    input: 'not-a-valid-ref-line\n',
    encoding: 'utf8'
  })
  assert.equal(invalidRes.status, 1)
  assert.match(invalidRes.stderr, /invalid stdin format/)

  const deleteOnlyRes = spawnSync(process.execPath, [scriptPath, 'origin'], {
    cwd: repoRoot,
    input:
      '(delete) 0000000000000000000000000000000000000000 refs/heads/old-branch bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n',
    encoding: 'utf8'
  })
  assert.equal(deleteOnlyRes.status, 0)
}

{
  const docsOnly = classifyChangedFiles(['AGENTS.md', 'docs/agents/workflow.md'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(docsOnly.isDocsOnly, true)
  assert.equal(docsOnly.touchesDocs, true)
  assert.equal(docsOnly.touchesRootFullConfig, false)

  const scriptChange = classifyChangedFiles(['packages/web-ui/scripts/generate-icons.mjs'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(scriptChange.touchesScripts, true)
  assert.equal(scriptChange.isDocsOnly, false)

  const generatedSource = classifyChangedFiles(['packages/web-ui/docs/button.md'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(generatedSource.touchesGeneratedSources, true)

  const navSource = classifyChangedFiles(
    ['packages/doc-demo-kit/src/web-ui-catalog/index.ts'],
    repoRoot,
    'HEAD',
    'HEAD'
  )
  assert.equal(navSource.touchesGeneratedSources, true)

  const rootConfig = classifyChangedFiles(['vite.config.ts'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(rootConfig.touchesRootFullConfig, true)

  const cspellConfig = classifyChangedFiles(['cspell.json'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(cspellConfig.touchesRootFullConfig, true)

  const lockfileOnly = classifyChangedFiles(['pnpm-lock.yaml'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(lockfileOnly.touchesRootFullConfig, false)

  const hookScriptChange = classifyChangedFiles(['.agents/hooks/pre-tool-guard.mjs'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(hookScriptChange.isDocsOnly, false)
  assert.equal(hookScriptChange.touchesScripts, true)
}

{
  assert.deepEqual(buildTurboTestArgs({ affected: false, nativeInterweave: true }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%'
  ])
  assert.deepEqual(buildTurboTestArgs({ affected: false, nativeInterweave: false }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%',
    '--filter=!@greypan/interweave'
  ])
  assert.deepEqual(buildTurboTestArgs({ affected: true, nativeInterweave: true }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%',
    '--affected'
  ])
  assert.deepEqual(buildTurboTestArgs({ affected: true, nativeInterweave: false }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%',
    '--affected',
    '--filter=!@greypan/interweave'
  ])
}

{
  const incremental = { isDocsOnly: false, touchesRootFullConfig: false }

  // 只有三个文档 demo 进入 affected 集合时，affected build 才保证它们的 dist 已就绪。
  assert.equal(
    shouldCheckCodeblocks({ routing: incremental, affectedPackages: new Set(['@greypan/dev-kit-demo']) }),
    true
  )
  assert.equal(
    shouldCheckCodeblocks({
      routing: incremental,
      affectedPackages: new Set(['@greypan/react-web-ui-demo', '@greypan/vue-web-ui-demo'])
    }),
    true
  )
  assert.equal(
    shouldCheckCodeblocks({ routing: incremental, affectedPackages: new Set(['@greypan/js-kit', '//']) }),
    false
  )
  assert.equal(
    shouldCheckCodeblocks({ routing: incremental, affectedPackages: new Set(['//']) }),
    false,
    'scripts-only 变更不应因缺失 demo dist 而假红'
  )

  // 全量模式与 dry-run 失败都保守执行；docs-only 始终跳过。
  assert.equal(
    shouldCheckCodeblocks({
      routing: { isDocsOnly: false, touchesRootFullConfig: true },
      affectedPackages: null
    }),
    true
  )
  assert.equal(shouldCheckCodeblocks({ routing: incremental, affectedPackages: null }), true)
  assert.equal(
    shouldCheckCodeblocks({
      routing: { isDocsOnly: true, touchesRootFullConfig: false },
      affectedPackages: new Set()
    }),
    false
  )
}

console.log('scripts/checks/check-pre-push.test.mjs: all assertions passed')
