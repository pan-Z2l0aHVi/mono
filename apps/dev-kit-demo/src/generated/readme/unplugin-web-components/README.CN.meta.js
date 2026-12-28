// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/unplugin-web-components" },
  { label: 'p', content: "<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/npm/v/@greypan/unplugin-web-components\" alt=\"npm version\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/npm/dm/@greypan/unplugin-web-components\" alt=\"npm downloads\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/node/v/@greypan/unplugin-web-components\" alt=\"node version\"></a>\n<a href=\"https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml\"><img src=\"https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg\" alt=\"CI\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/unplugin-web-components\"><img src=\"https://img.shields.io/npm/l/@greypan/unplugin-web-components\" alt=\"License: MIT\"></a>" },
  {
    label: 'blockquote',
    children: [
    { label: 'p', content: "在标签出现时自动导入 Web Components 的 Vite/Webpack 插件。" }
    ]
  },
  { label: 'p', content: "<a href=\"./README.md\">English</a> | 简体中文" },
  { label: 'p', content: "<strong>在线文档：</strong> <a href=\"https://greypan.com/mono/dev-kit-demo/unplugin-web-components/getting-started\">Dev Kit Demo</a>" },
  { label: 'h2', id: 'section-2', content: "安装" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">npm</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> install</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "npm", path: './codeblock/b8811c40ed72.npm' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">pnpm</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "pnpm", path: './codeblock/e61a3ec73ba7.pnpm' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">bun</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "bun", path: './codeblock/96e376410027.bun' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">yarn</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> -D</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/unplugin-web-components</span></span></code></pre>", lang: "yarn", path: './codeblock/894c18b8f858.yarn' },
  { label: 'h2', id: 'section-3', content: "快速开始" },
  { label: 'h3', id: 'section-4', content: "Vite" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// vite.config.ts</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> unpluginWebComponents </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/unplugin-web-components/vite'</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> { defineConfig } </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> 'vite'</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">export</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> default</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> defineConfig</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  plugins: [</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">    unpluginWebComponents</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      tagPrefix: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      packageName: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'@greypan/web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      sideEffects: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">true</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">    })</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  ]</span></span>\n<span class=\"line\"><span class=\"line-number\">13</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">})</span></span></code></pre>", lang: "ts", path: './codeblock/363f7680f464.ts' },
  { label: 'h3', id: 'section-5', content: "Webpack" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// webpack.config.ts</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> unpluginWebComponents </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/unplugin-web-components/webpack'</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">export</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> default</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  plugins: [</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">    unpluginWebComponents</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      tagPrefix: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      packageName: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'@greypan/web-ui'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">      sideEffects: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">true</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">    })</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  ]</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span></code></pre>", lang: "ts", path: './codeblock/6e5465831437.ts' },
  { label: 'p', content: "在 Vue 模板、React JSX/TSX 或 Vite HTML 入口中使用 <code>&lt;web-ui-button></code> 时，会自动注入对应组件导入：" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">&#x3C;!-- Vue --></span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">&#x3C;</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">template</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  &#x3C;</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">>点击我&#x3C;/</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">&#x3C;/</span><span style=\"--shiki-light:#22863A;--shiki-dark:#85E89D\">template</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span></code></pre>", lang: "vue", path: './codeblock/5ce500b9da84.vue' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// React</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">function</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> App</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">() {</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">  return</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> &#x3C;</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">>点击我&#x3C;/</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">web-ui-button</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">></span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span></code></pre>", lang: "tsx", path: './codeblock/8a73db64c99e.tsx' },
  { label: 'h2', id: 'section-6', content: "API" },
  { label: 'h3', id: 'section-7', content: "<code>unpluginWebComponents(options)</code>" },
  {
    label: 'table',
    children: [
    {
      label: 'tr',
      children: [
      { label: 'th', content: "参数" },
      { label: 'th', content: "类型" },
      { label: 'th', content: "默认值" },
      { label: 'th', content: "说明" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.tagPrefix</code>" },
      { label: 'td', content: "<code>string</code>" },
      { label: 'td', content: "" },
      { label: 'td', content: "组件标签前缀，例如 <code>'web-ui'</code>（内部自动转义正则元字符）。" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.packageName</code>" },
      { label: 'td', content: "<code>string</code>" },
      { label: 'td', content: "" },
      { label: 'td', content: "目标 npm 包名，例如 <code>'@greypan/web-ui'</code>。" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.sideEffects</code>" },
      { label: 'td', content: "<code>boolean</code>" },
      { label: 'td', content: "<code>false</code>" },
      { label: 'td', content: "为 <code>true</code> 时生成副作用导入（<code>import 'pkg/components/x'</code>），否则生成命名导入。" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.withStyle</code>" },
      { label: 'td', content: "<code>string</code>" },
      { label: 'td', content: "" },
      { label: 'td', content: "可选，随每个组件一并导入的样式文件名（<code>pkg/components/x/&lt;file></code>）。" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>options.ssr</code>" },
      { label: 'td', content: "<code>boolean</code>" },
      { label: 'td', content: "<code>true</code>" },
      { label: 'td', content: "是否在 SSR 构建阶段继续注入组件导入；设为 <code>false</code> 时在服务端构建中跳过自动注入。" }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-8', content: "SSR" },
  { label: 'p', content: "默认 <code>ssr: true</code> 会在客户端与服务端构建中均注入组件导入，避免 React/Vue SSR 中 PascalCase 标签缺少标识符绑定。" },
  { label: 'p', content: "若目标 Web Components 库尚未适配 SSR，可设置 <code>ssr: false</code> 在服务端构建阶段跳过模块注入：" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "Vite 6+ 在 <code>environment.config.consumer === 'server'</code> 时跳过。" },
    { label: 'li', content: "Vite 5 在 <code>transform</code> 收到 <code>options.ssr === true</code> 时跳过。" },
    { label: 'li', content: "Webpack 在 <code>target</code> 包含纯 Node 目标（<code>'node'</code>、<code>'async-node'</code> 及带版本号变体如 <code>'node18.12'</code> / <code>'async-node20'</code>，含数组形式）时跳过；浏览器或混合目标（<code>'web'</code>、<code>false</code>、<code>'node-webkit'</code>）仍正常注入。" }
    ]
  },
  { label: 'h3', id: 'section-9', content: "支持的打包器" },
  { label: 'p', content: "仅发布 <code>/vite</code> 和 <code>/webpack</code> 两个子路径：" },
  {
    label: 'table',
    children: [
    {
      label: 'tr',
      children: [
      { label: 'th', content: "入口" },
      { label: 'th', content: "模块转换" },
      { label: 'th', content: "HTML 注入" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>/vite</code>" },
      { label: 'td', content: "Vue（<code>.vue</code>）、React（<code>.tsx</code>/<code>.jsx</code>）" },
      { label: 'td', content: "Vite HTML 入口（<code>index.html</code>）" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>/webpack</code>" },
      { label: 'td', content: "Vue（<code>.vue</code>）、React（<code>.tsx</code>/<code>.jsx</code>）" },
      { label: 'td', content: "" }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-10', content: "文档导航" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "<a href=\"./docs/module-transforms.CN.md\">模块转换</a>：Vue SFC 与 React JSX/TSX 注入、指令序言保留与导入模式" },
    { label: 'li', content: "<a href=\"./docs/html-injection.CN.md\">HTML 注入</a>：Vite <code>transformIndexHtml</code> 注入规则、忽略区域与边界说明" }
    ]
  },
  { label: 'h2', id: 'section-11', content: "相关包" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/web-ui\"><code>@greypan/web-ui</code></a> — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。" },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/deps-reload\"><code>@greypan/deps-reload</code></a> — 监听本地依赖构建产物变化并自动刷新页面的 Vite/Webpack 插件。" },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/codeblock-sandbox\"><code>@greypan/codeblock-sandbox</code></a> — 框架无关的同源 iframe 代码块沙箱 SDK 与 Vite 插件。" },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/js-kit\"><code>@greypan/js-kit</code></a> — 框架无关的 TypeScript 工具函数与可组合插件构建器。" }
    ]
  },
  { label: 'h2', id: 'section-12', content: "License" },
  { label: 'p', content: "MIT" }
]

export default meta
