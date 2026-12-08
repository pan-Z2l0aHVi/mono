import { spawnSync } from 'node:child_process'

import { defineCatch, defineRunner, getWorkspaceRoot } from '@greypan/monorepo-kit'

import { isContextDocPath, isSparseCheckout } from '../../.agents/hooks/env-probe.mjs'
import { contextCorpus } from '../policies/context-corpus.mjs'
import { sharedPolicies } from '../policies/shared-policies.mjs'

import { runCheck } from './run-check.mjs'

function getStagedFiles(root) {
  const result = spawnSync('git', ['diff', '--cached', '--name-only'], {
    cwd: root,
    encoding: 'utf8'
  })
  if (result.error) {
    throw new Error(`check-pre-commit: failed to list staged files: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`check-pre-commit: git diff --cached exited ${result.status}: ${result.stderr.trim()}`)
  }
  return result.stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
}

const root = getWorkspaceRoot(import.meta.dirname)
const stagedFiles = getStagedFiles(root)
const touchesAgentDocs = stagedFiles.some(isContextDocPath)

let runContextCorpus = false
if (touchesAgentDocs) {
  if (isSparseCheckout(root, { strict: true })) {
    process.stderr.write(
      'check-pre-commit: sparse checkout detected; skipping contextCorpus (run --restore before push)\n'
    )
  } else {
    runContextCorpus = true
  }
}

// 提交边界：暂存文件格式/lint/cspell 由 `.vite-hooks/pre-commit` 前置 `vp staged` 负责，本脚本专注仓级策略。
await runCheck(() => {
  let chain = sharedPolicies.reduce((acc, policy) => acc.use(policy), defineRunner())
  if (runContextCorpus) {
    chain = chain.use(contextCorpus)
  }
  return chain.use(defineCatch()).make({ root, env: process.env })
})
