import { spawnSync } from 'node:child_process'

import { defineCatch, defineRunner, getWorkspaceRoot } from '@greypan/monorepo-kit'

import { contextCorpus } from '../policies/context-corpus.mjs'
import { sharedPolicies } from '../policies/shared-policies.mjs'
import { stagedClean } from '../policies/staged-clean.mjs'

import { runCheck } from './run-check.mjs'

function getStagedFiles(root) {
  const result = spawnSync('git', ['diff', '--cached', '--name-only'], {
    cwd: root,
    encoding: 'utf8'
  })
  if (result.error || result.status !== 0) return []
  return result.stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
}

function isSparseTree(root) {
  const cfg = spawnSync('git', ['config', '--bool', '--get', 'core.sparseCheckout'], {
    cwd: root,
    encoding: 'utf8'
  })
  if (cfg.status === 0 && cfg.stdout.trim() === 'true') return true
  const ls = spawnSync('git', ['ls-files', '-v'], { cwd: root, encoding: 'utf8' })
  if (ls.status !== 0) return false
  return ls.stdout.split(/\r?\n/).some(line => line.startsWith('S '))
}

const root = getWorkspaceRoot(import.meta.dirname)
const stagedFiles = getStagedFiles(root)
const touchesAgentDocs = stagedFiles.some(
  file => file.endsWith('.md') || file === 'AGENTS.md' || file.startsWith('.agents/')
)

let runContextCorpus = false
if (touchesAgentDocs) {
  if (isSparseTree(root)) {
    process.stderr.write(
      'check-pre-commit: sparse checkout detected; skipping contextCorpus (run --restore before push)\n'
    )
  } else {
    runContextCorpus = true
  }
}

// 提交边界。stagedClean 排最后：它按暂存文件跑工具链，代价最高，前面的判定先拦住便宜的失效。
await runCheck(() => {
  let chain = sharedPolicies.reduce((acc, policy) => acc.use(policy), defineRunner())
  if (runContextCorpus) {
    chain = chain.use(contextCorpus)
  }
  return chain.use(stagedClean).use(defineCatch()).make({ root, env: process.env })
})
