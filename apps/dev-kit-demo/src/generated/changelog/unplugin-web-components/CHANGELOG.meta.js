// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/unplugin-web-components" },
  { label: 'h2', id: 'section-2', content: "1.7.0" },
  { label: 'h3', id: 'section-3', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "e3c86fe: Add an optional <code>ssr?: boolean</code> option (defaulting to <code>true</code> to preserve existing behavior). When set to <code>false</code>, component auto-import injection is skipped for Vite SSR environments (both Vite 6+ <code>environment.config.consumer === 'server'</code> and Vite 5 <code>options.ssr === true</code>) and Webpack pure-Node targets (<code>node</code>, <code>async-node</code>, and versioned variants, while preserving injection for <code>web</code>, <code>false</code>, and <code>node-webkit</code>)." }
    ]
  },
  { label: 'h3', id: 'section-4', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9200526: Improve npm package metadata (<code>description</code>, <code>keywords</code>) and add related-package links in README for better discoverability." },
    { label: 'li', content: "fe8800f: Upgrade <code>unplugin</code> runtime dependency to <code>^3.8.0</code>." },
    { label: 'li', content: "Updated dependencies [9200526]" },
    { label: 'li', content: "Updated dependencies [a07d4de]" },
    { label: 'li', content: "Updated dependencies [9cfffed]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [4419053]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@6.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-5', content: "1.6.0" },
  { label: 'h3', id: 'section-6', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a670267: Export <code>./package.json</code> subpath, declare semver <code>peerDependencies</code> (<code>vite: >=5.0.0</code>, <code>webpack: ^5.0.0</code>) instead of workspace catalog aliases, switch internal <code>@greypan/js-kit</code> dependency to a caret range (<code>workspace:^</code>), include the MIT <code>LICENSE</code> file in published tarballs, and update README install commands and Vite examples." }
    ]
  },
  { label: 'h3', id: 'section-7', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [a670267]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-8', content: "1.5.5" },
  { label: 'h3', id: 'section-9', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [e057c53]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-10', content: "1.5.4" },
  { label: 'h3', id: 'section-11', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b8dd477: Complete npm package metadata (<code>keywords</code>, <code>homepage</code>, <code>bugs</code>, <code>author</code>, and <code>repository.directory</code>) to improve discoverability on npm." },
    { label: 'li', content: "Updated dependencies [b8dd477]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [f113d53]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@4.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-12', content: "1.5.3" },
  { label: 'h3', id: 'section-13', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "0024151: Split README install blocks into separate <code>npm</code>, <code>pnpm</code>, <code>bun</code>, and <code>yarn</code> fences for segmented switcher rendering." }
    ]
  },
  { label: 'h2', id: 'section-14', content: "1.5.2" },
  { label: 'h3', id: 'section-15', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [c1bd2ea]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.3.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-16', content: "1.5.1" },
  { label: 'h3', id: 'section-17', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [7eefb10]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.2.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-18', content: "1.5.0" },
  { label: 'h3', id: 'section-19', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9787a15: Remove <code>\"./package.json\"</code> from the package <code>exports</code> map." }
    ]
  },
  { label: 'h3', id: 'section-20', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [9787a15]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-21', content: "1.4.4" },
  { label: 'h3', id: 'section-22', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3c81816: Fix uppercase and mixed-case kebab web component tags in <code>.vue</code>, <code>.jsx</code>, and <code>.tsx</code> sources not being auto-imported by aligning the fast-path pre-filter with the case-insensitive tag matching regexes." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [3c81816]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.0.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-23', content: "1.4.3" },
  { label: 'h3', id: 'section-24', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [d0a9f32]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-25', content: "1.4.2" },
  { label: 'h3', id: 'section-26', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [1e52bc4]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@2.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-27', content: "1.4.0" },
  { label: 'h3', id: 'section-28', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "28a8dc5: Add <code>transformIndexHtml</code> auto-import support to the <code>/vite</code> entry for Vite HTML entry points, scanning case-insensitive kebab-case custom elements and injecting deduplicated static module imports into <code>&lt;head></code> while skipping quoted attributes, RAWTEXT/RCDATA regions, and HTML comments." },
    { label: 'li', content: "28a8dc5: Fix React directive prologue handling (preserving full module-top directive prologues) and Vue <code>&lt;script></code> / <code>&lt;script setup></code> injection boundaries (skipping <code>&lt;script setup src></code>). Clarify that only <code>/vite</code> and <code>/webpack</code> entries are published, with HTML injection exclusive to Vite." }
    ]
  },
  { label: 'h2', id: 'section-29', content: "1.3.2" },
  { label: 'h3', id: 'section-30', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "be4008b: Fix <code>/vite</code> subpath import examples in the README and standardize workspace dependency externalization." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [be4008b]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.6.2" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-31', content: "1.2.4" },
  { label: 'h3', id: 'section-32', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "8f4643d: Audit and reorganize package dependencies." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [8f4643d]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.5.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-33', content: "1.1.0" },
  { label: 'h3', id: 'section-34', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "4dfde81: Complete package dependency declarations and fix missing dependencies." }
    ]
  },
  { label: 'h3', id: 'section-35', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [4dfde81]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.1.0" }
        ]
      }
      ]
    }
    ]
  }
]

export default meta
