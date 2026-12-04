import assert from 'node:assert/strict'
import path from 'node:path'

import { classifyChangedFiles, parsePrePushLines } from './check-pre-push.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../..')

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

console.log('scripts/checks/check-pre-push.test.mjs: all assertions passed')
