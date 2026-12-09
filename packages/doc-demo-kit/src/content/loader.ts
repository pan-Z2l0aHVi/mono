import type { MetaNode } from '@greypan/md-to-meta'

import type { DemoThunk } from '../codeblock'

import { resolveReadmeLinks } from './readme'
/** demo 站的语种：中文是源语种，英文没有文件名后缀。 */
export type DemoLocale = 'zh-CN' | 'en'

/** 一个语种里按组件名索引的文档 meta。 */
export type MetaDocs = Map<string, MetaNode[]>

/** 宿主用 `import.meta.glob` 展开的生成物模块表；键由 `resolve` 给出。 */
export type MetaModuleMap = Record<string, () => Promise<{ default: MetaNode[] }>>

export interface MetaLoaderOptions {
  modules: MetaModuleMap
  /**
   * 把（语种, 组件）映射到 `modules` 的键。目录前缀是宿主自己的事实：生成器平铺，
   * 共享 core 只持有 `<component>.CN.meta.js` 命名契约，绝不 import app 内部路径。
   */
  resolve: (locale: DemoLocale, component: string) => string
}

/** 语料文件名契约：中文是源语种（`.CN`），英文没有后缀；目录前缀由宿主补。 */
export function metaFileOf(locale: DemoLocale, component: string): string {
  return locale === 'zh-CN' ? `${component}.CN.meta.js` : `${component}.meta.js`
}

export interface MetaLoader {
  /**
   * 按组件与语种装载 meta 模块。同一份模块只拉一次；失败不缓存，下次调用会重试。
   */
  loadMeta: (locale: DemoLocale, component: string) => Promise<MetaNode[]>
  /** 装载一组组件的 meta；返回的 Map 就是控制器的文档快照。 */
  loadMetaDocs: (locale: DemoLocale, components: string[]) => Promise<MetaDocs>
}

export function createMetaLoader({ modules, resolve }: MetaLoaderOptions): MetaLoader {
  const cache = new Map<string, Promise<MetaNode[]>>()
  function loadMeta(locale: DemoLocale, component: string): Promise<MetaNode[]> {
    const key = `${locale}/${component}`
    const cached = cache.get(key)
    if (cached) return cached
    const file = resolve(locale, component)
    const importModule = modules[file]
    if (!importModule) return Promise.reject(new Error(`Generated meta module is missing from glob: ${file}`))
    const pending = importModule().then(module => module.default)
    void pending.catch(() => cache.delete(key))
    cache.set(key, pending)
    return pending
  }
  async function loadMetaDocs(locale: DemoLocale, components: string[]): Promise<MetaDocs> {
    const entries = await Promise.all(
      components.map(async component => [component, await loadMeta(locale, component)] as const)
    )
    return new Map(entries)
  }
  return { loadMeta, loadMetaDocs }
}

const resolvedDemos = new WeakMap<DemoThunk, unknown>()
const pendingDemoLoads = new WeakMap<DemoThunk, Promise<unknown>>()

/** 读取已预载完成的运行示例默认导出；未就绪时返回 undefined，供宿主决定同步或异步挂载。 */
export function getResolvedDemo<T = unknown>(load: DemoThunk): T | undefined {
  return resolvedDemos.get(load) as T | undefined
}

/** 加载并缓存单个运行示例的默认导出；同一 thunk 并发复用，失败不缓存以便重试。 */
export function loadDemoModule<T = unknown>(load: DemoThunk): Promise<T> {
  if (resolvedDemos.has(load)) return Promise.resolve(resolvedDemos.get(load) as T)
  const inflight = pendingDemoLoads.get(load)
  if (inflight) return inflight as Promise<T>
  const pending = load()
    .then(module => {
      const resolved =
        module !== null && typeof module === 'object' && 'default' in module
          ? (module as { default: T }).default
          : (module as T)
      resolvedDemos.set(load, resolved)
      return resolved
    })
    .finally(() => {
      pendingDemoLoads.delete(load)
    })
  pendingDemoLoads.set(load, pending)
  return pending
}

/**
 * 预载当前文档里带 `load` 的代码块，切语种或切路由提交前先把运行示例拉下来并写入同步缓存。
 * 没有 `load` 的围栏只是源码，不需要额外请求。
 */
export async function prepareExamples(docs: MetaDocs): Promise<void> {
  const pending: Promise<unknown>[] = []
  for (const nodes of docs.values()) {
    for (const node of nodes) {
      if (node.label === 'codeblock' && node.load) pending.push(loadDemoModule(node.load))
    }
  }
  await Promise.all(pending)
}

export interface DemoMetaLoaderOptions {
  /** 宿主用 `import.meta.glob` 展开的生成物模块表。 */
  modules: MetaModuleMap
  /** 生成物目录前缀（glob 键的目录部分）。默认 `../generated`：生成器平铺，语种只体现在文件名后缀。 */
  generatedDir?: string
  /**
   * README 相对链接（`href="./`）指向的仓库基址。不配则原样返回节点；
   * 配了就由 `resolveDocLinks` 统一改写，宿主不再硬编码仓库 URL。
   */
  readmeBase?: string
}

export interface DemoMetaLoader extends MetaLoader {
  /** 把文档里的相对 README 链接指向配置的仓库位置；未配置 `readmeBase` 时原样返回。 */
  resolveDocLinks: (nodes: readonly MetaNode[]) => MetaNode[]
}

/**
 * 在 `createMetaLoader` 之上收敛两端逐字重复的 generated 目录契约与 README 链接配置：
 * 宿主只给出自己的 glob 模块表与仓库基址，文件名契约（`metaFileOf`）与链接改写都住在这里。
 */
export function createDemoMetaLoader({
  modules,
  generatedDir = '../generated',
  readmeBase
}: DemoMetaLoaderOptions): DemoMetaLoader {
  const loader = createMetaLoader({
    modules,
    resolve: (locale, component) => `${generatedDir}/${metaFileOf(locale, component)}`
  })
  return {
    loadMeta: loader.loadMeta,
    loadMetaDocs: loader.loadMetaDocs,
    resolveDocLinks: nodes => (readmeBase ? resolveReadmeLinks(nodes, readmeBase) : [...nodes])
  }
}
