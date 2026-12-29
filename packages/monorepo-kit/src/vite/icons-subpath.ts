// `./vite` 子入口现静态 re-export `@greypan/icons/vite`；
// `packages/monorepo-kit/package.json` 仍保持 `peerDependenciesMeta.@greypan/icons.optional = true`
// 以避免给未消费 `./vite` 的内部包（如 root / `@greypan/browser-kit`）制造 unmet-peer 告警，
// 仓内由 `devDependencies` 与 Turbo `^build` 保障构建和解析。
export {
  type IconsDevPlugin as IconsSubpathPlugin,
  type IconsDevPluginOptions as IconsSubpathPluginOptions,
  iconsDevPlugin as iconsSubpathPlugin,
  rewriteIconsToVirtualModules,
  VIRTUAL_ICON_PREFIX,
  withoutIconOptimizeDeps
} from '@greypan/icons/vite'
