// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/browser-kit" },
  { label: 'p', content: "<a href=\"https://www.npmjs.com/package/@greypan/browser-kit\"><img src=\"https://img.shields.io/npm/v/@greypan/browser-kit\" alt=\"npm version\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/browser-kit\"><img src=\"https://img.shields.io/npm/dm/@greypan/browser-kit\" alt=\"npm downloads\"></a>\n<a href=\"https://bundlephobia.com/package/@greypan/browser-kit\"><img src=\"https://img.shields.io/bundlephobia/minzip/@greypan/browser-kit\" alt=\"bundle size\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/browser-kit\"><img src=\"https://img.shields.io/node/v/@greypan/browser-kit\" alt=\"node version\"></a>\n<a href=\"https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml\"><img src=\"https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg\" alt=\"CI\"></a>\n<a href=\"https://www.npmjs.com/package/@greypan/browser-kit\"><img src=\"https://img.shields.io/npm/l/@greypan/browser-kit\" alt=\"License: MIT\"></a>" },
  {
    label: 'blockquote',
    children: [
    { label: 'p', content: "不绑框架的浏览器工具库，涵盖命名空间存储、可组合埋点、环境检测、DOM 指标、文件处理、剪贴板和同文档历史导航。" }
    ]
  },
  { label: 'p', content: "<a href=\"./README.md\">English</a> | 简体中文" },
  { label: 'p', content: "<strong>在线文档：</strong> <a href=\"https://greypan.com/mono/dev-kit-demo/browser-kit/getting-started\">Dev Kit Demo</a>" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "支持现代浏览器（<code>Chrome >= 111</code>、<code>Edge >= 111</code>、<code>Safari / iOS >= 16.4</code>、<code>Firefox >= 128</code>）。" },
    { label: 'li', content: "不绑定 React、Vue 或 Angular，任何前端项目都能直接用。" },
    { label: 'li', content: "纯 ES Module 发布，声明 <code>\"sideEffects\": false</code>，支持按子路径导入（<code>@greypan/browser-kit/&lt;module></code>）。" },
    { label: 'li', content: "根入口和所有子路径都自带完整的 <code>.d.ts</code> 类型声明。" }
    ]
  },
  { label: 'h2', id: 'section-2', content: "安装" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">npm</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> install</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/browser-kit</span></span></code></pre>", lang: "npm", path: './codeblock/1440a9a36db8.npm' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">pnpm</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/browser-kit</span></span></code></pre>", lang: "pnpm", path: './codeblock/d8a504e49e2b.pnpm' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">bun</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/browser-kit</span></span></code></pre>", lang: "bun", path: './codeblock/ed3c5ad8ba4e.bun' },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">yarn</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> add</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> @greypan/browser-kit</span></span></code></pre>", lang: "yarn", path: './codeblock/a2ca3ff823c0.yarn' },
  { label: 'p', content: "可从 <code>@greypan/browser-kit</code> 统一导入，或按子路径（如 <code>@greypan/browser-kit/storage</code>）直接引入单个模块。" },
  { label: 'h2', id: 'section-3', content: "快速开始" },
  { label: 'h3', id: 'section-4', content: "带命名空间与 TTL 的存储" },
  { label: 'p', content: "<code>defineLocal(namespace?)</code> 和 <code>defineSession(namespace?)</code> 按命名空间返回缓存单例。写入的值会附带元信息，过期键在下次读取时自动删除并返回默认值。" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> { defineLocal } </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/browser-kit/storage'</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">const</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> storage</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> =</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> defineLocal</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'my-app'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">)</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">storage.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">set</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'user'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, { name: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'Alice'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> })</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">storage.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">get</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">&#x3C;{ </span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">name</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">:</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> string</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> }>(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'user'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">) </span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// { name: 'Alice' }</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// 一小时后过期（单位 ms）</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">storage.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">set</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'token'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'abc123'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">3_600_000</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">)</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// 监听同源其他标签页的变更</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">const</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> unwatch</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> =</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> storage.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">watch</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">&#x3C;{ </span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">name</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">:</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> string</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> }>(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'user'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, (</span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">next</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, </span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">prev</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">) </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">=></span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">13</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  console.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">log</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'其他标签页更新了 user'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, next, prev)</span></span>\n<span class=\"line\"><span class=\"line-number\">14</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">})</span></span>\n<span class=\"line\"><span class=\"line-number\">15</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">unwatch</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">()</span></span></code></pre>", lang: "ts", path: './codeblock/786fac570240.ts' },
  { label: 'h3', id: 'section-5', content: "可组合埋点上报" },
  { label: 'p', content: "从 <code>defineTracker()</code> 出发，用 <code>.use()</code> 按需叠加插件。把 <code>defineBatchTrack()</code> 放在 <code>defineLastWords()</code> 和 <code>definePageErrors()</code> 之前，确保页面退出时会先冲刷批量缓冲，捕获的页面错误也会经过批量通道。" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  defineBatchTrack,</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  defineLastWords,</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  defineOfflineRestore,</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  definePageErrors,</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  defineTracker</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">} </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/browser-kit/tracker'</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">const</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> tracker</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> =</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> defineTracker</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  url: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'/api/track'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">,</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  persistenceKey: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'main-app'</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">})</span></span>\n<span class=\"line\"><span class=\"line-number\">13</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  .</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">use</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">defineBatchTrack</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({ defaultBatchDelay: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">500</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, maxChunkKB: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">64</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> }))</span></span>\n<span class=\"line\"><span class=\"line-number\">14</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  .</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">use</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">defineOfflineRestore</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">())</span></span>\n<span class=\"line\"><span class=\"line-number\">15</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  .</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">use</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">defineLastWords</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">())</span></span>\n<span class=\"line\"><span class=\"line-number\">16</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  .</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">use</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">definePageErrors</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({ maxErrors: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">20</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, dedupeWindowMs: </span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\">5_000</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> }))</span></span>\n<span class=\"line\"><span class=\"line-number\">17</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  .</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">make</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">()</span></span>\n<span class=\"line\"><span class=\"line-number\">18</span></span>\n<span class=\"line\"><span class=\"line-number\">19</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">tracker.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">track</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({ event: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'page_view'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, path: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'/'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> })</span></span>\n<span class=\"line\"><span class=\"line-number\">20</span></span>\n<span class=\"line\"><span class=\"line-number\">21</span><span style=\"--shiki-light:#6A737D;--shiki-dark:#6A737D\">// 实例销毁时移除全局监听（不会清空 outbox）</span></span>\n<span class=\"line\"><span class=\"line-number\">22</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">tracker.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">stop</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">()</span></span></code></pre>", lang: "ts", path: './codeblock/079bcfdeaeed.ts' },
  { label: 'h3', id: 'section-6', content: "剪贴板与历史导航" },
  { label: 'codeblock', content: "<pre class=\"shiki shiki-themes github-light github-dark mdm-code\" style=\"--shiki-light:#24292e;--shiki-dark:#e1e4e8;--shiki-light-bg:#fff;--shiki-dark-bg:#24292e\" tabindex=\"0\"><code><span class=\"line\"><span class=\"line-number\">1</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> { copyToClipboard } </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/browser-kit/copy'</span></span>\n<span class=\"line\"><span class=\"line-number\">2</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">import</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> { defineHistoryNav } </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">from</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\"> '@greypan/browser-kit/history-nav'</span></span>\n<span class=\"line\"><span class=\"line-number\">3</span></span>\n<span class=\"line\"><span class=\"line-number\">4</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">await</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> copyToClipboard</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'https://example.com/share'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">)</span></span>\n<span class=\"line\"><span class=\"line-number\">5</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">await</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> copyToClipboard</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">new</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> Blob</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">([</span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'&#x3C;b>Copied&#x3C;/b>'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">], { type: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'text/html'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> }))</span></span>\n<span class=\"line\"><span class=\"line-number\">6</span></span>\n<span class=\"line\"><span class=\"line-number\">7</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">const</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> nav</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> =</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\"> defineHistoryNav</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">({ namespace: </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'my-app'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> })</span></span>\n<span class=\"line\"><span class=\"line-number\">8</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">const</span><span style=\"--shiki-light:#005CC5;--shiki-dark:#79B8FF\"> stop</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\"> =</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> nav.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">onCurrentEntryChange</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(({ </span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">from</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, </span><span style=\"--shiki-light:#E36209;--shiki-dark:#FFAB70\">navigationType</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> }) </span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">=></span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> {</span></span>\n<span class=\"line\"><span class=\"line-number\">9</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  console.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">log</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">(navigationType, from?.url, </span><span style=\"--shiki-light:#032F62;--shiki-dark:#9ECBFF\">'->'</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">, nav.currentEntry?.url)</span></span>\n<span class=\"line\"><span class=\"line-number\">10</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">})</span></span>\n<span class=\"line\"><span class=\"line-number\">11</span></span>\n<span class=\"line\"><span class=\"line-number\">12</span><span style=\"--shiki-light:#D73A49;--shiki-dark:#F97583\">if</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\"> (nav.canGoBack) {</span></span>\n<span class=\"line\"><span class=\"line-number\">13</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">  history.</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">back</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">()</span></span>\n<span class=\"line\"><span class=\"line-number\">14</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">}</span></span>\n<span class=\"line\"><span class=\"line-number\">15</span></span>\n<span class=\"line\"><span class=\"line-number\">16</span><span style=\"--shiki-light:#6F42C1;--shiki-dark:#B392F0\">stop</span><span style=\"--shiki-light:#24292E;--shiki-dark:#E1E4E8\">()</span></span></code></pre>", lang: "ts", path: './codeblock/535b72540a5e.ts' },
  { label: 'h2', id: 'section-7', content: "模块总览" },
  {
    label: 'table',
    children: [
    {
      label: 'tr',
      children: [
      { label: 'th', content: "子路径" },
      { label: 'th', content: "核心导出" },
      { label: 'th', content: "适用场景" },
      { label: 'th', content: "文档" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/storage</code>" },
      { label: 'td', content: "<code>defineStorage</code>、<code>defineLocal</code>、<code>defineSession</code>、<code>local</code>、<code>session</code>" },
      { label: 'td', content: "可扩展的 <code>localStorage</code> / <code>sessionStorage</code>：命名空间、TTL 过期、配额清理与跨标签页 <code>watch()</code>" },
      { label: 'td', content: "<a href=\"./docs/storage.CN.md\"><code>docs/storage.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/tracker</code>" },
      { label: 'td', content: "<code>defineTracker</code>、<code>defineBatchTrack</code>、<code>defineOfflineRestore</code>、<code>defineLastWords</code>、<code>definePageErrors</code>" },
      { label: 'td', content: "可组合埋点队列：批量聚合、64 KB 分片、离线恢复、页面退出冲刷与页面错误收集" },
      { label: 'td', content: "<a href=\"./docs/tracker.CN.md\"><code>docs/tracker.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/env</code>" },
      { label: 'td', content: "<code>env</code>、<code>canUseDOM</code>、<code>isBrowserOrWorker</code>" },
      { label: 'td', content: "DOM/Worker 运行时判断，以及按需读取的系统、浏览器、WebView、iframe、PWA 与 SSR 检测" },
      { label: 'td', content: "<a href=\"./docs/env.CN.md\"><code>docs/env.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/dom</code>" },
      { label: 'td', content: "<code>getViewportSize</code>、<code>getRootScrollTop</code>、<code>getRootScrollLeft</code>" },
      { label: 'td', content: "读取视口尺寸与根滚动偏移，带 SSR 降级" },
      { label: 'td', content: "<a href=\"./docs/dom.CN.md\"><code>docs/dom.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/expanding-field</code>" },
      { label: 'td', content: "<code>bindExpandingField</code>（<code>ExpandingFieldBinding</code>、<code>ExpandingFieldHandle</code>）" },
      { label: 'td', content: "协调工具条展开式字段（搜索框、筛选框）的焦点归还、外点/失焦收起、同级控件点击与 Escape 退出" },
      { label: 'td', content: "" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/file</code>" },
      { label: 'td', content: "<code>downloadFile</code>、<code>getImageInfo</code>、<code>isValidBase64</code>、<code>base64ToFile</code>、<code>fileToBase64</code>、<code>isSameFileType</code>" },
      { label: 'td', content: "流式文件下载（含进度回调）、图片宽高读取、Base64 互转与文件头 Magic Number 类型校验" },
      { label: 'td', content: "<a href=\"./docs/file.CN.md\"><code>docs/file.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/copy</code>" },
      { label: 'td', content: "<code>copyToClipboard</code>" },
      { label: 'td', content: "把字符串或 <code>Blob</code> 写入剪贴板，支持自定义 MIME 和兼容回退" },
      { label: 'td', content: "<a href=\"./docs/copy.CN.md\"><code>docs/copy.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/history-nav</code>" },
      { label: 'td', content: "<code>defineHistoryNav</code>" },
      { label: 'td', content: "只读同文档导航栈跟踪（<code>canGoBack</code>、<code>canGoForward</code>、<code>entries()</code>）" },
      { label: 'td', content: "<a href=\"./docs/history-nav.CN.md\"><code>docs/history-nav.CN.md</code></a>" }
      ]
    },
    {
      label: 'tr',
      children: [
      { label: 'td', content: "<code>@greypan/browser-kit/section-hash</code>" },
      { label: 'td', content: "<code>createSectionHashController</code>、<code>resolveActiveSectionId</code>、<code>decodeHashId</code>、<code>encodeHashFragment</code>" },
      { label: 'td', content: "防抖滚动章节 URL hash 同步与锚点定位恢复（支持异步挂载与布局偏移补偿）" },
      { label: 'td', content: "<a href=\"./docs/section-hash.CN.md\"><code>docs/section-hash.CN.md</code></a>" }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-8', content: "兼容性与使用边界" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "SSR 行为：<code>dom</code> 工具返回 <code>0</code> 或 <code>{ width: 0, height: 0 }</code>，<code>defineHistoryNav()</code> 返回空操作实例，所有 <code>env</code> 属性在缺少 <code>window</code> 或 <code>navigator</code> 时都能安全读取（<code>env.isSsr</code> 和 <code>env.isDesktop</code> 为 <code>true</code>，其余为 <code>false</code>）。<code>storage</code> 的读写和 <code>watch()</code> 会静默跳过不抛错，Tracker 生命周期插件（<code>defineLastWords</code>、<code>defineOfflineRestore</code>、<code>definePageErrors</code>）不做任何操作，但保留 <code>stop()</code> 方法。<code>file</code> 和 <code>copy</code> 仅限浏览器端使用。" },
    { label: 'li', content: "受限存储与配额：在隐私模式或沙箱 iframe 中，访问 <code>localStorage</code> 或 <code>sessionStorage</code> 可能会抛出 <code>SecurityError</code>。此时 <code>storage.set()</code> 返回 <code>false</code>，<code>storage.get()</code> 返回默认值。遇到 <code>QuotaExceededError</code> 时，<code>storage.set()</code> 会自动清理当前命名空间下的过期键并重试一次。<code>defineTracker()</code> 在持久化失败时会退回内存队列（至少投递一次）。" },
    { label: 'li', content: "<code>storage.watch()</code> 只跨标签页触发：浏览器原生的 <code>storage</code> 事件只在同源的其他标签页触发，不会在当前调用 <code>set()</code> 的页面触发。同标签页内通信请用 <code>BroadcastChannel</code> 或应用状态。" },
    { label: 'li', content: "Tracker 传输与跨域：默认优先用 <code>navigator.sendBeacon()</code>，被拒收或出错时回退到 <code>fetch(url, { method: 'POST', keepalive: true, mode: 'no-cors' })</code>。两者都以 <code>text/plain</code> 发送 JSON 字符串来避开跨域预检，也可以通过 <code>defineTracker()</code> 的 <code>transport</code> 选项自行替换。" },
    { label: 'li', content: "同源多 Tracker 隔离：同一个页面创建多个 Tracker 实例时，请传入不同的 <code>persistenceKey</code>，避免共用同一个 <code>localStorage</code> 队列键（<code>tracker:queue:&lt;persistenceKey></code>）。" },
    { label: 'li', content: "剪贴板回退：<code>copyToClipboard()</code> 基于 <code>copy-to-clipboard</code>，安全上下文下优先用 <code>navigator.clipboard</code>，否则回退到 <code>document.execCommand('copy')</code>。传入 <code>Blob</code> 时会自动读取文本内容，并按 <code>options.format || blob.type || 'text/plain'</code> 决定 MIME 类型。" },
    { label: 'li', content: "历史导航范围：<code>defineHistoryNav()</code> 是幂等单例，独立记录同文档内的导航变化（<code>pushState</code>、<code>replaceState</code>、<code>popstate</code>、<code>hashchange</code>），默认存到 <code>sessionStorage</code>（受限时退回内存），不会改动 <code>history.state</code>。它不负责跨文档整页跳转或 <code>'reload'</code> 检测。调用 <code>dispose()</code> 可以还原原生的 <code>history.pushState</code> 和 <code>history.replaceState</code>。" }
    ]
  },
  { label: 'h2', id: 'section-9', content: "相关包" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/js-kit\"><code>@greypan/js-kit</code></a> — 框架无关的 TypeScript 工具函数与可组合插件构建器。" },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/web-ui\"><code>@greypan/web-ui</code></a> — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。" },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/codeblock-sandbox\"><code>@greypan/codeblock-sandbox</code></a> — 框架无关的同源 iframe 代码块沙箱 SDK 与 Vite 插件。" },
    { label: 'li', content: "<a href=\"https://www.npmjs.com/package/@greypan/deps-reload\"><code>@greypan/deps-reload</code></a> — 监听本地依赖构建产物变化并自动刷新页面的 Vite/Webpack 插件。" }
    ]
  },
  { label: 'h2', id: 'section-10', content: "License" },
  { label: 'p', content: "MIT" }
]

export default meta
