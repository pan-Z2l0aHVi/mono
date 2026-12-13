// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/codeblock-sandbox" },
  { label: 'h2', id: 'section-2', content: "1.1.0" },
  { label: 'h3', id: 'section-3', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0024151: Wrap the generated sandbox HTML container directly in <code>&lt;web-ui-theme></code>, sync <code>?theme=</code> before first paint, add <code>wrapBodyContent</code> option (defaulting to true when <code>injectBaseStyle</code> is enabled or a prebuilt <code>#codeblock-sandbox-theme</code> + <code>#codeblock-sandbox-root</code> shell is present, preserving <code>document.body</code> when <code>injectBaseStyle: false</code> is used standalone), adopt late <code>document.body</code> appends into <code>#codeblock-sandbox-root</code>, restore pre-existing <code>&lt;web-ui-theme></code> attributes on <code>dispose()</code>, and update README install blocks to segmented package-manager fences." },
    { label: 'li', content: "7c645f2: Mount <code>&lt;web-ui-theme></code> internally in the sandbox guest client, sync its <code>appearance</code> attribute with host theme changes, and derive base guest control styles from <code>--wui-*</code> design tokens. Adds <code>@greypan/web-ui</code> as a runtime dependency and requires <code>lit</code> as a peerDependency to back the <code>&lt;web-ui-theme></code> custom element." }
    ]
  },
  { label: 'h3', id: 'section-4', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a77ff08: Replace nonexistent <code>--wui-color-surface-control-hover</code> with <code>--wui-color-surface-secondary</code> and remove redundant default <code>motion=\"system\"</code> on <code>&lt;web-ui-theme></code>." },
    { label: 'li', content: "Updated dependencies [d75605e]" },
    { label: 'li', content: "Updated dependencies [0a4a2d7]" },
    { label: 'li', content: "Updated dependencies [c271d9e]" },
    { label: 'li', content: "Updated dependencies [93399e7]" },
    { label: 'li', content: "Updated dependencies [f35fb38]" },
    { label: 'li', content: "Updated dependencies [b5140b5]" },
    { label: 'li', content: "Updated dependencies [2e7b4ab]" },
    { label: 'li', content: "Updated dependencies [6f9b1d2]" },
    { label: 'li', content: "Updated dependencies [ab70269]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [a77ff08]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/web-ui@16.4.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-5', content: "1.0.0" },
  { label: 'h3', id: 'section-6', content: "Major Changes" },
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
