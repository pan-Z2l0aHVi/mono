// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/unplugin-web-components" },
  { label: 'p', content: "<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/npm/v/@greypan/unplugin-web-components\" alt=\"npm version\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/npm/dm/@greypan/unplugin-web-components\" alt=\"npm downloads\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/node/v/@greypan/unplugin-web-components\" alt=\"node version\"></a>\n<a href=\"https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml\"><img src=\"https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg\" alt=\"CI\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/npm/l/@greypan/unplugin-web-components\" alt=\"License: MIT\"></a>" },
  {
    label: 'blockquote',
    children: [
    { label: 'p', content: "Vite and Webpack plugin that imports web components when their tags appear." }
    ]
  },
  { label: 'p', content: "English | <a href=\"./README.CN.md\">简体中文</a>" },
  { label: 'p', content: "<strong>Online Docs:</strong> <a href=\"https://greypan.com/mono/dev-kit-demo/unplugin-web-components/getting-started\">Dev Kit Demo</a>" },
  { label: 'h2', id: 'section-2', content: "Install" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">npm</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> install</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "npm", path: './codeblock/b8811c40ed72.npm' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">pnpm</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "pnpm", path: './codeblock/e61a3ec73ba7.pnpm' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">bun</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "bun", path: './codeblock/96e376410027.bun' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">yarn</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "yarn", path: './codeblock/894c18b8f858.yarn' },
  { label: 'h2', id: 'section-3', content: "Quick start" },
  { label: 'h3', id: 'section-4', content: "Vite" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// vite.config.ts</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> unpluginWebComponents </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/unplugin-web-components/vite'</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> { defineConfig } </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> 'vite'</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">export</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> default</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> defineConfig</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  plugins: [</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">    unpluginWebComponents</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      tagPrefix: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      packageName: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'@greypan/web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      sideEffects: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">true</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">    })</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  ]</span></span>\n<span class=\"line\"><span class=\"line-number\">13</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">})</span></span></code></pre>", lang: "ts", path: './codeblock/363f7680f464.ts' },
  { label: 'h3', id: 'section-5', content: "Webpack" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// webpack.config.ts</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> unpluginWebComponents </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/unplugin-web-components/webpack'</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">export</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> default</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  plugins: [</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">    unpluginWebComponents</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      tagPrefix: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      packageName: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'@greypan/web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      sideEffects: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">true</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">    })</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  ]</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span></code></pre>", lang: "ts", path: './codeblock/6e5465831437.ts' },
  { label: 'p', content: "When you use <code>&lt;web-ui-button></code> in a Vue template, React JSX/TSX, or a Vite HTML entry, the matching import is injected automatically:" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">&#x3C;!-- Vue --></span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">&#x3C;</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">template</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  &#x3C;</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">>Click me&#x3C;/</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">&#x3C;/</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">template</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span></code></pre>", lang: "vue", path: './codeblock/1d327d35fce1.vue' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// React</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">function</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> App</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">() {</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">  return</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> &#x3C;</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">>Click me&#x3C;/</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span></code></pre>", lang: "tsx", path: './codeblock/dfedab37000c.tsx' },
  { label: 'h2', id: 'section-6', content: "API" },
  { label: 'h3', id: 'section-7', content: "<code>unpluginWebComponents(options)</code>" },
  {
    label: 'table',
    children: [
    {
      label: 'tr',
      children: [
      { label: 'th', content: "Parameter" },
      { label: 'th', content: "Type" },
      { label: 'th', content: "Default" },
      { label: 'th', content: "Description" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.tagPrefix</code>" },
      { label: 'td', content: "<code>string</code>" },
      { label: 'td', content: "" },
      { label: 'td', content: "Component tag prefix, for example <code>'web-ui'</code> (regex metacharacters are safely escaped)." }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.packageName</code>" },
      { label: 'td', content: "<code>string</code>" },
      { label: 'td', content: "" },
      { label: 'td', content: "Target npm package name, for example <code>'@greypan/web-ui'</code>." }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.sideEffects</code>" },
      { label: 'td', content: "<code>boolean</code>" },
      { label: 'td', content: "<code>false</code>" },
      { label: 'td', content: "Emit side-effect imports (<code>import 'pkg/components/x'</code>) instead of named imports." }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.withStyle</code>" },
      { label: 'td', content: "<code>string</code>" },
      { label: 'td', content: "" },
      { label: 'td', content: "Optional stylesheet filename imported alongside each component (<code>pkg/components/x/&lt;file></code>)." }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.ssr</code>" },
      { label: 'td', content: "<code>boolean</code>" },
      { label: 'td', content: "<code>true</code>" },
      { label: 'td', content: "Keep injecting component imports during SSR builds. Set to <code>false</code> to skip server builds." }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-8', content: "SSR" },
  { label: 'p', content: "By default (<code>ssr: true</code>), component imports are injected in both client and server builds so PascalCase tags in React/Vue SSR do not lose identifier bindings." },
  { label: 'p', content: "If you are using a third-party Web Components library that is not yet SSR-safe, set <code>ssr: false</code> to skip module transform injection during server builds:" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "Vite 6+ skips when <code>environment.config.consumer === 'server'</code>." },
    { label: 'li', content: "Vite 5 skips when <code>transform</code> receives <code>options.ssr === true</code>." },
    { label: 'li', content: "Webpack skips pure Node targets (<code>'node'</code>, <code>'async-node'</code>, and versioned variants like <code>'node18.12'</code> or <code>'async-node20'</code>, including array targets), while browser and hybrid targets (<code>'web'</code>, <code>false</code>, <code>'node-webkit'</code>) still receive injection." }
    ]
  },
  { label: 'h3', id: 'section-9', content: "Supported bundlers" },
  { label: 'p', content: "Only <code>/vite</code> and <code>/webpack</code> subpath exports are published:" },
  {
    label: 'table',
    children: [
    {
      label: 'tr',
      children: [
      { label: 'th', content: "Entry" },
      { label: 'th', content: "Module transforms" },
      { label: 'th', content: "HTML injection" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>/vite</code>" },
      { label: 'td', content: "Vue (<code>.vue</code>), React (<code>.tsx</code>/<code>.jsx</code>)" },
      { label: 'td', content: "Vite HTML entry (<code>index.html</code>)" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>/webpack</code>" },
      { label: 'td', content: "Vue (<code>.vue</code>), React (<code>.tsx</code>/<code>.jsx</code>)" },
      { label: 'td', content: "" }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-10', content: "Documentation" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "<a href=\"./docs/module-transforms.md\">Module transforms</a>: Vue SFC &amp; React JSX/TSX injection, directive prologues, and import modes" },
    { label: 'li', content: "<a href=\"./docs/html-injection.md\">HTML injection</a>: Vite <code>transformIndexHtml</code> rules, ignored regions, and boundaries" }
    ]
  },
  { label: 'h2', id: 'section-11', content: "Related packages" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/web-ui\"><code>@greypan/web-ui</code></a> — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS." },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/deps-reload\"><code>@greypan/deps-reload</code></a> — Vite and Webpack dev-server plugin for auto-reloading local dependency builds." },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/codeblock-sandbox\"><code>@greypan/codeblock-sandbox</code></a> — Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin." },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/js-kit\"><code>@greypan/js-kit</code></a> — Framework-free TypeScript utilities and composable plugin builder." }
    ]
  },
  { label: 'h2', id: 'section-12', content: "License" },
  { label: 'p', content: "MIT" }
]

export default meta
