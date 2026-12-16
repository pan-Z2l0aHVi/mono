import { defineCatalogUsage } from '@greypan/monorepo-kit'

/**
 * 保证 `pnpm-workspace.yaml` 顶层 `catalog:` 无悬空条目：每项都必须在根/workspace `package.json`
 * 或 `overrides:` 中至少有一处 `catalog:` 引用，防止清理依赖后遗留孤立 catalog 版本项。
 */
export const catalogUsage = defineCatalogUsage()
