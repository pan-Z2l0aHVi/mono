import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { fromAny } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import { toast } from '../components/toast'

const execFileAsync = promisify(execFile)
const packageRoot = resolve(import.meta.dirname, '../..')
const distComponentsIndex = resolve(packageRoot, 'dist/components/index.js')

describe('web-ui SSR / 纯 Node 环境安全', () => {
  it('在无 DOM 的 Node 环境中运行', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof document).toBe('undefined')
  })

  it('toast 全套命令式 API 在无 DOM 环境下不抛错', () => {
    const id1 = toast('hello')
    const id2 = toast.success('ok')
    const id3 = toast.info('info')
    const id4 = toast.warning('warn')
    const id5 = toast.error('err')

    for (const id of [id1, id2, id3, id4, id5]) {
      expect(typeof id).toBe('string')
      expect(id.length).toBeGreaterThan(0)
    }

    expect(() => toast.close(id1)).not.toThrow()
    expect(() => toast.clear()).not.toThrow()
    expect(() => toast._reset()).not.toThrow()
  })

  it('纯 Node ESM 进程导入 dist 全部入口（主入口、全部组件、icons、vite）及调用 toast 零抛错', async ctx => {
    if (!existsSync(distComponentsIndex)) {
      if (process.env.CI) {
        throw new Error(`Missing built artifact in CI: ${distComponentsIndex}. Run @greypan/web-ui build before test.`)
      }
      ctx.skip('dist/components/index.js 尚未构建，跳过产物导入验证')
    }

    const componentsDir = resolve(packageRoot, 'dist/components')
    const entries = await readdir(componentsDir, { withFileTypes: true })
    const componentUrls = entries
      .filter(entry => entry.isDirectory() && existsSync(resolve(componentsDir, entry.name, 'index.js')))
      .map(entry => pathToFileURL(resolve(componentsDir, entry.name, 'index.js')).href)

    expect(componentUrls.length).toBeGreaterThan(0)

    const allUrls = [
      pathToFileURL(distComponentsIndex).href,
      pathToFileURL(resolve(packageRoot, 'dist/icons/index.js')).href,
      pathToFileURL(resolve(packageRoot, 'dist/vite/index.js')).href,
      ...componentUrls
    ]

    const script = `
        const urls = JSON.parse(process.argv[1]);
        if (typeof window !== 'undefined' || typeof document !== 'undefined') {
          throw new Error('Expected pure Node environment without window/document');
        }
        for (const url of urls) {
          await import(url);
        }
        const { toast } = await import(${JSON.stringify(pathToFileURL(resolve(componentsDir, 'toast/index.js')).href)});
        const id = toast('ssr');
        toast.success('ok');
        toast.info('info');
        toast.warning('warn');
        toast.error('err');
        toast.close(id);
        toast.clear();
        toast._reset();
        console.log(JSON.stringify({ imported: urls.length, toastId: id }));
      `

    const { stdout } = await execFileAsync(process.execPath, [
      '--input-type=module',
      '-e',
      script,
      JSON.stringify(allUrls)
    ])
    const result = fromAny<{ imported: number; toastId: string }, unknown>(JSON.parse(stdout.trim()))

    expect(result.imported).toBe(allUrls.length)
    expect(result.toastId.length).toBeGreaterThan(0)
  }, 30_000)
})
