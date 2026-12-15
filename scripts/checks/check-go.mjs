import { defineCatch, defineRunner, getWorkspaceRoot } from '@greypan/monorepo-kit'

import { fullCheckout } from '../policies/full-checkout.mjs'
import { goCheck } from '../policies/go-check.mjs'

import { runCheck } from './run-check.mjs'

await runCheck(() =>
  defineRunner()
    .use(fullCheckout)
    .use(goCheck)
    .use(defineCatch())
    .make({ root: getWorkspaceRoot(import.meta.dirname), env: process.env })
)
