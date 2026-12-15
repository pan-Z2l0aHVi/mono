import { defineCatch, defineRunner, defineShellI18nCatalog, getWorkspaceRoot } from '@greypan/monorepo-kit'
import { expect, it } from 'vite-plus/test'

// 语种与 PO 目录是应用自己的事实：中文是源语种，英文随 PO 入库（覆盖 main 与 ts 两个 adapter）。
const shellI18nCatalog = defineShellI18nCatalog({
  app: 'apps/interweave/frontend',
  locales: { source: 'zh-CN', targets: ['en'] },
  directory: 'src/locales'
})

// interweave 前端源码文件较多，并行跑测试时 wuchale 子进程抽取可能超过默认 5s 超时。
it('壳文案译文完整，且与当前源码抽取一致', async () => {
  const kit = defineRunner()
    .use(shellI18nCatalog)
    .use(defineCatch())
    .make({ root: getWorkspaceRoot(import.meta.dirname), env: process.env })
  const result = await kit.run()
  expect(result.ok ? '' : result.error).toBe('')
}, 30_000)
