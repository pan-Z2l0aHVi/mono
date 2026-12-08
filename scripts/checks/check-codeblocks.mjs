import { defineCatch, defineRunner, getWorkspaceRoot } from '@greypan/monorepo-kit'

import { codeblockTypecheck } from '../policies/codeblock-typecheck.mjs'
import { fullCheckout } from '../policies/full-checkout.mjs'

import { runCheck } from './run-check.mjs'

// 生成物围栏片段的独立编译检查。放在 Build 之后执行：片段 import 的 workspace 包导出 dist，
// 干净 checkout 上必须先构建；对生成物本身的即时性校验仍由 Build 前的 check-generated 持有。
// fullCheckout 在前：稀疏检出下生成物目录可能成片缺失，报「无片段」会把检出状态说成扫描失效。
await runCheck(() => {
  const root = getWorkspaceRoot(import.meta.dirname)
  return defineRunner().use(fullCheckout).use(codeblockTypecheck).use(defineCatch()).make({ root, env: process.env })
})
