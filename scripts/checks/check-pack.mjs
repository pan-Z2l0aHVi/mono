import { defineCatch, defineRunner, getWorkspaceRoot } from '@greypan/monorepo-kit'

import { packageContract } from '../policies/package-contract.mjs'

import { runCheck } from './run-check.mjs'

// 发布包契约：通过真实 `pnpm pack` tarball 校验导出、`sideEffects`、依赖协议与 `LICENSE`。
await runCheck(() =>
  defineRunner()
    .use(packageContract)
    .use(defineCatch())
    .make({ root: getWorkspaceRoot(import.meta.dirname), env: process.env })
)
