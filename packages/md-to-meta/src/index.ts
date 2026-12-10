/**
 * 根入口仅导出跨环境纯类型（含全仓已入库 `*.meta.d.ts` 引用的 `MetaNode`），不带任何运行时代码。
 * 运行时与工具链能力按运行面从子路径导入：
 * - `@greypan/md-to-meta/contract`：零依赖类名常量、文本辅助与错误类
 * - `@greypan/md-to-meta/scrollable-table`：零第三方依赖的表格横向滚动 DOM 辅助
 * - `@greypan/md-to-meta/browser`：浏览器实时解析与高亮运行时（零 `node:` 依赖）
 * - `@greypan/md-to-meta/node`：Node 生成、落盘、校验、meta 序列化与 CLI
 * - `@greypan/md-to-meta/vite`：Vite 生成插件与虚拟主题插件
 */
export type { CodeFile, DerivedFence, FenceDeriveFn, FenceDeriveInput, MetaNode } from './contract'
export type { RuntimeHighlightOptions, RuntimeLangId } from './highlight/runtime'
export type { ThemePair } from './highlight/shared'
export type { ParseOptions, ParsedMarkdown } from './markdown'
export type { CliDeps } from './node/cli'
export type {
  GeneratedFile,
  GenerateResult,
  MdToMetaCodeblockOptions,
  MdToMetaOptions,
  ResolvedOptions
} from './node/types'
export type { MdToMetaThemeOptions } from './vite'
