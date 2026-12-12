import assert from 'node:assert/strict'

import { runCheckCode } from './check-code.mjs'

// 全部通过时保持任务顺序且返回 ok: true
{
  const tasks = [
    { name: 'slow-ok', command: process.execPath, args: ['-e', 'setTimeout(() => process.exit(0), 60)'] },
    { name: 'fast-ok', command: process.execPath, args: ['-e', 'process.exit(0)'] }
  ]
  const res = await runCheckCode({ root: process.cwd(), tasks })
  assert.equal(res.ok, true)
  assert.equal(res.error, undefined)
  assert.deepEqual(
    res.outcomes.map(item => item.task.name),
    ['slow-ok', 'fast-ok']
  )
}

// 多项失败时等待全部退出并按任务定义顺序汇总全部失败证据
{
  const tasks = [
    {
      name: 'first-fail',
      command: process.execPath,
      args: ['-e', 'setTimeout(() => { console.error("first boom"); process.exit(2) }, 50)']
    },
    { name: 'middle-ok', command: process.execPath, args: ['-e', 'process.exit(0)'] },
    {
      name: 'last-fail',
      command: process.execPath,
      args: ['-e', 'console.error("last boom"); process.exit(3)']
    }
  ]
  const res = await runCheckCode({ root: process.cwd(), tasks })
  assert.equal(res.ok, false)
  assert.ok(res.error)
  assert.match(res.error, /\[first-fail\] failed:\nfirst boom/)
  assert.match(res.error, /\[last-fail\] failed:\nlast boom/)
  assert.ok(res.error.indexOf('[first-fail]') < res.error.indexOf('[last-fail]'))
}

console.log('scripts/checks/check-code.test.mjs: all assertions passed')
