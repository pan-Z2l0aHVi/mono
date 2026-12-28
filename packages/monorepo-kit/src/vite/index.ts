// cspell:words llms
// Vite 配置文件的适配面：dev 证书、浏览器测试的 API 端口、通用构建/测试默认值与全仓统一的 Rolldown vendor 分包
// helper 都在 `vite.config.ts` 求值时生效，不是提交边界上的判定，所以是 Vite 子入口而不是主入口。
// 主入口不导出它们：入口的消费者是 Node 脚本，不该为了这些配置符号把 Vite 的类型面摊给每个 import。

export {
  BROWSER_LIST,
  BROWSER_TARGET,
  baseTestConfig,
  resolveAppLogLevel,
  resolveBuildEnv,
  type BaseTestConfig,
  type BuildEnv
} from './defaults'
export { devHttpsPlugin, resolveDevCertDir, type DevHttpsOptions } from './dev-https'
export {
  createHttp2CodeSplitting,
  type Http2CodeSplittingConfig,
  type Http2CodeSplittingGroup,
  type Http2CodeSplittingOptions
} from './http2-code-splitting'
export {
  iconsSubpathPlugin,
  rewriteBareIconsImports,
  type IconsSubpathPlugin,
  type IconsSubpathPluginOptions
} from './icons-subpath'
export { testPorts, type TestPortsPluginOptions } from './ports'
export { preloadChunksPlugin, type PreloadChunksOptions } from './preload-chunks'
export {
  buildCanonicalUrl,
  escapeHtmlAttr,
  escapeHtmlText,
  escapeXml,
  injectNoindexMeta,
  isIndexableRoute,
  normalizeBasePath,
  normalizeRouteSlug,
  normalizeSiteOrigin,
  renderLlmsTxt,
  renderRobotsTxt,
  renderSeoRouteHtml,
  renderSitemapXml,
  resolveAbsoluteAssetUrl,
  seoStaticPagesPlugin,
  serializeJsonLd,
  stripImagePreloadLinks,
  type RenderSeoHtmlInput,
  type SeoOgImage,
  type SeoRouteEntry,
  type SeoStaticPagesOptions
} from './seo-static-pages'
export {
  vendorCodeSplittingGroups,
  type VendorCodeSplittingFramework,
  type VendorCodeSplittingGroup,
  type VendorCodeSplittingOptions
} from './vendor-code-splitting'
