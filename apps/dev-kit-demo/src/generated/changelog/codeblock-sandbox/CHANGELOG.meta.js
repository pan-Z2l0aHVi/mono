// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/codeblock-sandbox" },
  { label: 'h2', id: 'section-2', content: "1.0.0" },
  { label: 'h3', id: 'section-3', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Initial public release of <code>@greypan/codeblock-sandbox</code>:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Layered SDK architecture across <code>./core</code> (universal protocol, URL params, height clamping, safe console serialization), <code>.</code> (Host SDK), <code>./client</code> (Guest iframe SDK), and <code>./vite</code> (Vite plugin)." },
        { label: 'li', content: "Headless Host SDK (<code>createSandboxHost</code> &amp; <code>defineSandboxHost</code>) powered by <code>@greypan/js-kit</code> <code>definePlugin</code>, featuring unified <code>attach(frame)</code> lifecycle management, <code>withAutoHeight</code>, <code>withLoadTimeout</code>, and <code>withHostConsoleBridge</code>." },
        { label: 'li', content: "Guest runtime (<code>mountSandboxClient</code> &amp; <code>defineSandboxClient</code>) with one-time URL parameter snapshotting, deferred post-load <code>ready</code> handshake, prototype-safe manifest lookup, <code>ResizeObserver</code> height tracking, error boundary, and <code>withClientConsoleBridge</code>." },
        { label: 'li', content: "Vite plugin (<code>codeblockSandbox</code> default export) supporting custom <code>entries</code>, zero-config <code>*.meta.js</code> scanning, <code>clientEntry</code> normalization, nested <code>sandboxHtmlFile</code> paths, and on-demand chunk splitting." }
        ]
      }
      ]
    }
    ]
  }
]

export default meta
