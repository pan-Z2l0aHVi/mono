import {
  iconsDevPlugin,
  rewriteIconsToVirtualModules as upstreamRewrite,
  VIRTUAL_ICON_PREFIX as UPSTREAM_VIRTUAL_ICON_PREFIX,
  withoutIconOptimizeDeps as upstreamWithoutIconOptimizeDeps
} from '@greypan/icons/vite'
import { describe, expect, it } from 'vite-plus/test'

import {
  iconsSubpathPlugin,
  rewriteIconsToVirtualModules,
  VIRTUAL_ICON_PREFIX,
  withoutIconOptimizeDeps
} from '../icons-subpath'

describe('monorepo-kit icons-subpath re-export', () => {
  it('原样转出 @greypan/icons/vite 的既有运行时符号与别名', () => {
    expect(iconsSubpathPlugin).toBe(iconsDevPlugin)
    expect(rewriteIconsToVirtualModules).toBe(upstreamRewrite)
    expect(VIRTUAL_ICON_PREFIX).toBe(UPSTREAM_VIRTUAL_ICON_PREFIX)
    expect(withoutIconOptimizeDeps).toBe(upstreamWithoutIconOptimizeDeps)
  })
})
