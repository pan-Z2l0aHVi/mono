/*
 * 置空 `window.ScrollTimeline`：让 OverlayScrollbars 走 JS 变量驱动的 handle 位移路径。
 *
 * 为什么要有这一步：OverlayScrollbars v2 在支持 `ScrollTimeline` 的引擎上用 scroll() 时间线
 * 动画驱动 thumb 位移（`--os-scroll-percent` 变量路径被整体跳过，位置完全交给动画）。时间线
 * 的滚动区间取自滚动源的可滚动溢出，而 **WebKit 在内容高度动态变化后不重算隐式时间线的
 * 区间**——区间停在某个历史布局值上。虚拟化列表（virtua）的估算高度会在滚动过程中不断修正，
 * 区间于是长期偏离真实布局：列表滚到底、甚至把 thumb 拖到轨道底端，画面上的 thumb 仍停在
 * 半途，轨道下端留白且无法继续拖动；窗口 resize 会强制区间重算、thumb 立即归位——这是定位
 * 该缺陷的关键实验（2026-11 真机 WKWebView 实测，Chrome 无此问题）。
 *
 * 置空后库按「无 ScrollTimeline 环境」（Firefox 即此形态）的既定路径工作：滚动事件同步
 * `--os-scroll-percent` 变量，thumb 位置与库缓存的几何永远一致。代价是 thumb 位移从合成器
 * 动画退回主线程样式更新，肉眼无差别。
 *
 * 双路径挂载说明：当 `overlayscrollbars` 被 Rolldown 拆入独立 `vue-third-party-vendor`
 * chunk 时，ESM 静态导入提升机制会让该 chunk 先于入口模块体求值，导致仅靠 JS 入口导入的守卫
 * 落于 `overlayscrollbars` 顶层读取 `window.ScrollTimeline` 之后。因此生产与开发主路径已前移
 * 至 `index.html` `<head>` 中的同步经典 `<script>`；本模块保留并继续由 `src/app-bootstrap.ts`
 * 导入，专门为不经过 `index.html` 的 Vitest（jsdom / browser / browser-touch）测试环境兜底。
 */

if (typeof window !== 'undefined') {
  ;(window as unknown as { ScrollTimeline?: unknown }).ScrollTimeline = undefined
}
