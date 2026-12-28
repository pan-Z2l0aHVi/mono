<script setup lang="ts">
import { lucideBoxes, lucideCode, lucideLayoutGrid, lucidePackage } from '@greypan/icons/lucide'
import { tablerBrandTypescript } from '@greypan/icons/tabler'
import { useHead } from '@unhead/vue'
import { useRouter } from 'vue-router'

import Codeblock from '@/components/example-doc/components/meta/components/codeblock/index.vue'

import QuickLinkCard from './-components/quick-link-card/index.vue'

definePage({
  meta: {
    search: {
      zh: '总览',
      en: 'Overview',
      keywords: 'home js-kit browser-kit deps-reload unplugin-web-components codeblock-sandbox',
      order: 10
    }
  }
})

useHead({ title: () => '总览' })

const router = useRouter()

const INSTALL_COMMANDS = [
  ['npm', 'npm install @greypan/js-kit @greypan/browser-kit'],
  ['pnpm', 'pnpm add @greypan/js-kit @greypan/browser-kit'],
  ['bun', 'bun add @greypan/js-kit @greypan/browser-kit'],
  ['yarn', 'yarn add @greypan/js-kit @greypan/browser-kit']
].map(([name, command]) => ({
  value: name!,
  label: name!,
  node: {
    label: 'codeblock' as const,
    lang: name,
    content: `<pre class="shiki mdm-code"><code><span class="line"><span class="line-number">1</span><span style="--shiki-light:#6F42C1;--shiki-dark:#B392F0">${name}</span><span style="--shiki-light:#032F62;--shiki-dark:#9ECBFF">${command!.slice(name!.length)}</span></span></code></pre>`
  }
}))

interface ModuleLink {
  path: string
  label: string
  desc: () => string
}

interface ModuleGroup {
  id: 'js-kit' | 'browser-kit'
  title: string
  description: () => string
  links: ModuleLink[]
}

// 文案延迟到渲染期求值，确保切换中英文时卡片与特性列表同步刷新。
const features = [
  { id: 'zero-framework', icon: lucideCode, label: () => '零框架依赖' },
  { id: 'typescript', icon: tablerBrandTypescript, label: () => 'TypeScript 类型安全' },
  { id: 'esm-treeshake', icon: lucidePackage, label: () => 'ESM 与按需导出' },
  { id: 'composable', icon: lucideBoxes, label: () => '可组合插件架构' }
]

const moduleGroups: ModuleGroup[] = [
  {
    id: 'js-kit',
    title: '@greypan/js-kit',
    description: () => '适用于浏览器、Node.js 与 Worker 的通用工具集',
    links: [
      { path: '/js-kit/plugin-system', label: 'plugin-system', desc: () => '插件组合、批量聚合事件与 ACK 确认队列' },
      { path: '/js-kit/url', label: 'url', desc: () => '查询参数解析、拼接与 URL 规范化' },
      { path: '/js-kit/date', label: 'date', desc: () => '时间戳归一化与中英文相对时间格式化' },
      { path: '/js-kit/number', label: 'number', desc: () => '范围裁剪、精度处理与数值格式化' },
      { path: '/js-kit/string', label: 'string', desc: () => '文件扩展名提取与常用字符串工具' },
      { path: '/js-kit/timer', label: 'timer', desc: () => '可取消防抖控制对象与可控定时器插件' },
      { path: '/js-kit/paradigm', label: 'paradigm', desc: () => 'Result 类型、错误兜底与异步链式组合' },
      { path: '/js-kit/shortcut', label: 'shortcut', desc: () => '同步/异步安全执行包装（safeCall）' },
      { path: '/js-kit/utility-types', label: 'utility-types', desc: () => '只读、深度可选与品牌类型工具集' }
    ]
  },
  {
    id: 'browser-kit',
    title: '@greypan/browser-kit',
    description: () => '面向现代浏览器的运行时与交互工具集',
    links: [
      { path: '/browser-kit/storage', label: 'storage', desc: () => '命名空间存储、TTL 过期与跨标签页监听' },
      { path: '/browser-kit/tracker', label: 'tracker', desc: () => '可组合埋点内核、自动采集插件与离线队列' },
      { path: '/browser-kit/env', label: 'env', desc: () => 'SSR 守卫、浏览器与设备环境检测' },
      { path: '/browser-kit/dom', label: 'dom', desc: () => '视口尺寸、滚动位置与基础 DOM 查询' },
      { path: '/browser-kit/file', label: 'file', desc: () => 'Base64 校验解析与浏览器文件下载' },
      { path: '/browser-kit/copy', label: 'copy', desc: () => '文本与 Blob 剪贴板写入及降级兜底' },
      { path: '/browser-kit/history-nav', label: 'history-nav', desc: () => '同文档导航拦截与前进后退状态管理' },
      { path: '/browser-kit/section-hash', label: 'section-hash', desc: () => '防抖滚动章节 hash 同步与锚点定位恢复' }
    ]
  }
]

// 子路径部署（GITHUB_BASE_PATH）下必须带上 BASE_URL 前缀，避免图标 404。
const logoWebpSrc = `${import.meta.env.BASE_URL}kit-transparent.webp`
const logoSrc = `${import.meta.env.BASE_URL}kit-transparent.png`
</script>

<template>
  <div class="mx-auto flex max-w-4xl flex-col items-center py-8 text-center sm:py-12">
    <header class="mb-6 flex flex-col items-center text-center">
      <div class="group relative mb-7">
        <div
          class="absolute -inset-1.5 rounded-[34px] bg-linear-to-tr from-[#d96bd9] via-[#9076f5] to-[#4e7ef5] opacity-35 blur-xl transition-opacity duration-[calc(var(--wui-duration-focus,200ms)*2.5)] group-hover:opacity-65 motion-reduce:transition-none sm:rounded-[38px]"
        ></div>
        <picture class="relative block">
          <source :srcset="logoWebpSrc" type="image/webp" />
          <img
            :src="logoSrc"
            alt="Dev Kit Logo"
            width="144"
            height="144"
            fetchpriority="high"
            class="relative h-28 w-28 rounded-[28px] border border-(--wui-color-border) bg-(--wui-color-surface) object-contain p-3.5 shadow-xl transition-transform duration-[calc(var(--wui-duration-focus,200ms)*1.5)] group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100 sm:h-36 sm:w-36 sm:rounded-[32px] sm:p-4"
          />
        </picture>
      </div>

      <h1 class="mb-4 text-[32px] font-bold tracking-tight text-(--wui-color-text) text-balance">@greypan Dev Kit</h1>
      <p class="max-w-2xl text-sm leading-relaxed text-(--wui-color-text-secondary) text-pretty">
        纯 TypeScript 工具库与构建插件，不依赖任何前端框架。
      </p>
    </header>

    <div data-testid="home-hero-actions" class="mb-8 flex flex-wrap items-center justify-center gap-3">
      <web-ui-button
        variant="primary"
        class="[--wui-button-cursor:pointer]"
        @click="router.push('/js-kit/getting-started')"
      >
        快速开始
      </web-ui-button>
      <web-ui-button class="[--wui-button-cursor:pointer]" @click="router.push('/browser-kit/getting-started')">
        浏览器工具
      </web-ui-button>
    </div>

    <section class="mb-12 w-full text-left" aria-label="安装">
      <Codeblock :nodes="[]" :preview="false" :variants="INSTALL_COMMANDS" switch-label="包管理器" />
    </section>

    <div
      data-testid="home-features-grid"
      class="mb-14 grid w-full grid-cols-2 gap-x-4 gap-y-3 text-left sm:gap-x-6 lg:grid-cols-4"
    >
      <div
        v-for="feature in features"
        :key="feature.id"
        class="flex min-w-0 items-center gap-2.5 text-sm text-(--wui-color-text-secondary)"
      >
        <web-ui-icon :icon="feature.icon" class="shrink-0 text-(--wui-color-accent)"></web-ui-icon>
        <span class="min-w-0 font-medium leading-snug text-(--wui-color-text)">{{ feature.label() }}</span>
      </div>
    </div>

    <section class="mb-16 flex w-full flex-col gap-12 text-left" aria-label="工具包入口">
      <div class="flex flex-col gap-4">
        <div class="flex flex-col items-start gap-1">
          <h2 class="text-[20px] font-semibold tracking-tight text-(--wui-color-text)">工具库</h2>
          <span class="text-xs text-(--wui-color-text-tertiary)">不绑框架的常用工具，浏览器和 Node.js 都能直接用</span>
        </div>

        <!-- 使用原生 Grid repeat(auto-fit, minmax(...)) 按可用宽度自动切换列数，避免 container-type 与合成层叠加 -->
        <div class="grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-6">
          <article
            class="wui-glass isolate flex min-w-0 flex-col gap-5 rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none] [--wui-glass-corner-radius:24px]"
          >
            <!-- SVG 示例图像：多模块组合汇入核心 -->
            <div
              class="flex min-h-34 items-center justify-center rounded-2xl border border-(--wui-color-border)/50 bg-(--wui-color-page)/70 p-4 shadow-xs"
            >
              <svg viewBox="0 0 280 100" fill="none" class="h-24 w-full max-w-[260px]" aria-hidden="true">
                <circle cx="210" cy="50" r="36" fill="var(--wui-color-accent)" fill-opacity="0.08" />
                <circle cx="210" cy="50" r="24" fill="var(--wui-color-accent)" fill-opacity="0.12" />

                <path
                  d="M 88 26 C 128 26, 138 50, 174 50"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.45"
                  stroke-width="2"
                  stroke-linecap="round"
                />
                <path
                  d="M 88 74 C 128 74, 138 50, 174 50"
                  stroke="var(--wui-color-border)"
                  stroke-width="2"
                  stroke-dasharray="4 4"
                  stroke-linecap="round"
                />
                <path
                  d="M 96 50 L 174 50"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.7"
                  stroke-width="2"
                  stroke-linecap="round"
                />

                <rect
                  x="22"
                  y="14"
                  width="66"
                  height="24"
                  rx="10"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-border)"
                />
                <circle cx="34" cy="26" r="4" fill="var(--wui-color-accent)" />
                <rect
                  x="44"
                  y="24"
                  width="32"
                  height="4"
                  rx="2"
                  fill="var(--wui-color-text-tertiary)"
                  fill-opacity="0.45"
                />

                <rect
                  x="30"
                  y="38"
                  width="66"
                  height="24"
                  rx="10"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.5"
                />
                <circle cx="42" cy="50" r="4" fill="var(--wui-color-success)" />
                <rect x="52" y="48" width="32" height="4" rx="2" fill="var(--wui-color-text)" fill-opacity="0.65" />

                <rect
                  x="22"
                  y="62"
                  width="66"
                  height="24"
                  rx="10"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-border)"
                />
                <circle cx="34" cy="74" r="4" fill="var(--wui-color-text-tertiary)" fill-opacity="0.6" />
                <rect
                  x="44"
                  y="72"
                  width="32"
                  height="4"
                  rx="2"
                  fill="var(--wui-color-text-tertiary)"
                  fill-opacity="0.45"
                />

                <rect
                  x="182"
                  y="22"
                  width="56"
                  height="56"
                  rx="18"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.65"
                  stroke-width="1.5"
                />
                <rect x="196" y="36" width="12" height="12" rx="4" fill="var(--wui-color-accent)" />
                <rect x="212" y="36" width="12" height="12" rx="4" fill="var(--wui-color-accent)" fill-opacity="0.35" />
                <rect x="196" y="52" width="12" height="12" rx="4" fill="var(--wui-color-accent)" fill-opacity="0.35" />
                <rect
                  x="212"
                  y="52"
                  width="12"
                  height="12"
                  rx="4"
                  fill="var(--wui-color-success)"
                  fill-opacity="0.85"
                />
              </svg>
            </div>

            <div class="flex flex-1 flex-col gap-4 border-t border-(--wui-color-border)/45 pt-4">
              <div class="flex flex-col gap-1.5">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="min-w-0 break-words text-[15px] font-semibold tracking-tight text-(--wui-color-text)">
                    @greypan/<wbr />js-kit
                  </h3>
                  <span class="shrink-0 text-xs text-(--wui-color-text-tertiary)">9 个模块</span>
                </div>
                <p class="m-0 text-xs leading-relaxed text-(--wui-color-text-secondary)">
                  通用 JavaScript / TypeScript 工具与可组合插件系统，适用于浏览器、Node.js 与 Worker。
                </p>
              </div>
              <div class="mt-auto flex flex-wrap items-center gap-1.5">
                <web-ui-button
                  variant="secondary"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/js-kit/getting-started')"
                >
                  快速开始
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/js-kit/plugin-system')"
                >
                  浏览模块
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/js-kit/changelog')"
                >
                  更新日志
                </web-ui-button>
              </div>
            </div>
          </article>

          <article
            class="wui-glass isolate flex min-w-0 flex-col gap-5 rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none] [--wui-glass-corner-radius:24px]"
          >
            <!-- SVG 示例图像：浏览器窗口与多能力悬浮卡片 -->
            <div
              class="flex min-h-34 items-center justify-center rounded-2xl border border-(--wui-color-border)/50 bg-(--wui-color-page)/70 p-4 shadow-xs"
            >
              <svg viewBox="0 0 280 100" fill="none" class="h-24 w-full max-w-[260px]" aria-hidden="true">
                <rect
                  x="32"
                  y="10"
                  width="216"
                  height="82"
                  rx="16"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-border)"
                />
                <line x1="32" y1="30" x2="248" y2="30" stroke="var(--wui-color-border)" stroke-opacity="0.6" />
                <circle cx="46" cy="20" r="3" fill="var(--wui-color-text-tertiary)" fill-opacity="0.45" />
                <circle cx="56" cy="20" r="3" fill="var(--wui-color-text-tertiary)" fill-opacity="0.45" />
                <circle cx="66" cy="20" r="3" fill="var(--wui-color-text-tertiary)" fill-opacity="0.45" />
                <rect x="88" y="16" width="104" height="8" rx="4" fill="var(--wui-color-surface-secondary)" />

                <rect
                  x="46"
                  y="40"
                  width="88"
                  height="40"
                  rx="10"
                  fill="var(--wui-color-page)"
                  stroke="var(--wui-color-border)"
                  stroke-opacity="0.7"
                />
                <rect x="56" y="50" width="38" height="5" rx="2.5" fill="var(--wui-color-accent)" fill-opacity="0.85" />
                <rect
                  x="56"
                  y="61"
                  width="60"
                  height="4"
                  rx="2"
                  fill="var(--wui-color-text-tertiary)"
                  fill-opacity="0.4"
                />
                <rect
                  x="56"
                  y="69"
                  width="44"
                  height="4"
                  rx="2"
                  fill="var(--wui-color-text-tertiary)"
                  fill-opacity="0.25"
                />

                <rect
                  x="146"
                  y="40"
                  width="88"
                  height="40"
                  rx="10"
                  fill="var(--wui-color-accent)"
                  fill-opacity="0.08"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.35"
                />
                <circle
                  cx="190"
                  cy="60"
                  r="14"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.25"
                  stroke-width="1.5"
                />
                <circle
                  cx="190"
                  cy="60"
                  r="8"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.55"
                  stroke-width="1.5"
                />
                <circle cx="190" cy="60" r="3.5" fill="var(--wui-color-accent)" />
              </svg>
            </div>

            <div class="flex flex-1 flex-col gap-4 border-t border-(--wui-color-border)/45 pt-4">
              <div class="flex flex-col gap-1.5">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="min-w-0 break-words text-[15px] font-semibold tracking-tight text-(--wui-color-text)">
                    @greypan/<wbr />browser-kit
                  </h3>
                  <span class="shrink-0 text-xs text-(--wui-color-text-tertiary)">8 个模块</span>
                </div>
                <p class="m-0 text-xs leading-relaxed text-(--wui-color-text-secondary)">
                  浏览器运行时工具集：带 TTL 的命名空间存储、可组合埋点、环境检测、文件下载、剪贴板与历史导航。
                </p>
              </div>
              <div class="mt-auto flex flex-wrap items-center gap-1.5">
                <web-ui-button
                  variant="secondary"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/browser-kit/getting-started')"
                >
                  快速开始
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/browser-kit/storage')"
                >
                  浏览模块
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/browser-kit/changelog')"
                >
                  更新日志
                </web-ui-button>
              </div>
            </div>
          </article>
        </div>
      </div>

      <div class="flex flex-col gap-4">
        <div class="flex flex-col items-start gap-1">
          <h2 class="text-[20px] font-semibold tracking-tight text-(--wui-color-text)">构建插件</h2>
          <span class="text-xs text-(--wui-color-text-tertiary)">配合 Vite、Webpack 使用的构建与文档沙箱插件</span>
        </div>

        <div class="grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,250px),1fr))] gap-6">
          <article
            class="wui-glass isolate flex min-w-0 flex-col gap-5 rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none] [--wui-glass-corner-radius:24px]"
          >
            <!-- SVG 示例图像：产物变更驱动页面自动刷新 -->
            <div
              class="flex min-h-24 items-center justify-center rounded-2xl border border-(--wui-color-border)/50 bg-(--wui-color-page)/70 p-3.5 shadow-xs"
            >
              <svg viewBox="0 0 220 72" fill="none" class="h-18 w-full max-w-[210px]" aria-hidden="true">
                <rect
                  x="18"
                  y="14"
                  width="44"
                  height="44"
                  rx="12"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-border)"
                />
                <path
                  d="M 40 24 L 51 30.5 V 41.5 L 40 48 L 29 41.5 V 30.5 Z"
                  stroke="var(--wui-color-accent)"
                  stroke-width="1.6"
                  fill="var(--wui-color-accent)"
                  fill-opacity="0.12"
                  stroke-linejoin="round"
                />

                <path
                  d="M 72 36 H 134"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.6"
                  stroke-width="2"
                  stroke-dasharray="4 4"
                  stroke-linecap="round"
                />
                <path
                  d="M 128 31 L 135 36 L 128 41"
                  stroke="var(--wui-color-accent)"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />

                <rect
                  x="146"
                  y="14"
                  width="56"
                  height="44"
                  rx="12"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.5"
                />
                <path
                  d="M 182 32 A 10 10 0 1 0 183 41"
                  stroke="var(--wui-color-accent)"
                  stroke-width="2"
                  stroke-linecap="round"
                />
                <path
                  d="M 178 32 H 184 V 26"
                  stroke="var(--wui-color-accent)"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>

            <div class="flex flex-1 flex-col gap-4 border-t border-(--wui-color-border)/45 pt-4">
              <div class="flex flex-col gap-1.5">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="min-w-0 break-words text-[15px] font-semibold tracking-tight text-(--wui-color-text)">
                    @greypan/<wbr />deps-reload
                  </h3>
                  <span class="shrink-0 text-xs text-(--wui-color-text-tertiary)">2 篇文档</span>
                </div>
                <p class="m-0 text-xs leading-relaxed text-(--wui-color-text-secondary)">
                  本地依赖构建产物变化时自动刷新页面，支持 Vite 与 Webpack，始终消费真实 dist 产物。
                </p>
              </div>
              <div class="mt-auto flex flex-wrap items-center gap-1.5">
                <web-ui-button
                  variant="secondary"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/deps-reload/getting-started')"
                >
                  快速开始
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/deps-reload/vite')"
                >
                  浏览文档
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/deps-reload/changelog')"
                >
                  更新日志
                </web-ui-button>
              </div>
            </div>
          </article>

          <article
            class="wui-glass isolate flex min-w-0 flex-col gap-5 rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none] [--wui-glass-corner-radius:24px]"
          >
            <!-- SVG 示例图像：标签识别与组件自动装配 -->
            <div
              class="flex min-h-24 items-center justify-center rounded-2xl border border-(--wui-color-border)/50 bg-(--wui-color-page)/70 p-3.5 shadow-xs"
            >
              <svg viewBox="0 0 220 72" fill="none" class="h-18 w-full max-w-[210px]" aria-hidden="true">
                <rect
                  x="18"
                  y="14"
                  width="48"
                  height="44"
                  rx="12"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-border)"
                />
                <path
                  d="M 35 30 L 28 36 L 35 42"
                  stroke="var(--wui-color-text-secondary)"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path
                  d="M 49 30 L 56 36 L 49 42"
                  stroke="var(--wui-color-text-secondary)"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <line
                  x1="44"
                  y1="28"
                  x2="40"
                  y2="44"
                  stroke="var(--wui-color-accent)"
                  stroke-width="2"
                  stroke-linecap="round"
                />

                <path
                  d="M 76 36 H 116"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.6"
                  stroke-width="2"
                  stroke-linecap="round"
                />
                <path
                  d="M 110 31 L 117 36 L 110 41"
                  stroke="var(--wui-color-accent)"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />

                <rect
                  x="128"
                  y="12"
                  width="74"
                  height="48"
                  rx="12"
                  fill="var(--wui-color-surface)"
                  stroke="var(--wui-color-accent)"
                  stroke-opacity="0.45"
                />
                <rect x="138" y="21" width="32" height="10" rx="5" fill="var(--wui-color-accent)" fill-opacity="0.85" />
                <rect x="174" y="21" width="18" height="10" rx="5" fill="var(--wui-color-surface-secondary)" />
                <rect x="138" y="36" width="54" height="14" rx="6" fill="var(--wui-color-accent)" fill-opacity="0.14" />
                <circle cx="148" cy="43" r="3" fill="var(--wui-color-accent)" />
                <rect
                  x="155"
                  y="41"
                  width="28"
                  height="4"
                  rx="2"
                  fill="var(--wui-color-text-secondary)"
                  fill-opacity="0.55"
                />
              </svg>
            </div>

            <div class="flex flex-1 flex-col gap-4 border-t border-(--wui-color-border)/45 pt-4">
              <div class="flex flex-col gap-1.5">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="min-w-0 break-words text-[15px] font-semibold tracking-tight text-(--wui-color-text)">
                    @greypan/<wbr />unplugin-web-components
                  </h3>
                  <span class="shrink-0 text-xs text-(--wui-color-text-tertiary)">2 篇文档</span>
                </div>
                <p class="m-0 text-xs leading-relaxed text-(--wui-color-text-secondary)">
                  在 Vue、React（JSX/TSX）与 Vite HTML 入口中按标签自动注入 Web Components 导入。
                </p>
              </div>
              <div class="mt-auto flex flex-wrap items-center gap-1.5">
                <web-ui-button
                  variant="secondary"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/unplugin-web-components/getting-started')"
                >
                  快速开始
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/unplugin-web-components/module-transforms')"
                >
                  浏览文档
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/unplugin-web-components/changelog')"
                >
                  更新日志
                </web-ui-button>
              </div>
            </div>
          </article>

          <article
            class="wui-glass isolate flex min-w-0 flex-col gap-5 rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none] [--wui-glass-corner-radius:24px]"
          >
            <!-- 保留 codeblock-sandbox 双栏沙箱窗口示意图 -->
            <div
              class="flex min-h-24 items-stretch gap-2 rounded-2xl border border-(--wui-color-border)/50 bg-(--wui-color-page)/70 p-2.5 shadow-xs"
            >
              <div
                class="flex flex-1 flex-col justify-center gap-1.5 rounded-xl bg-(--wui-color-surface) p-2.5 shadow-xs"
              >
                <div class="h-1.5 w-3/4 rounded-full bg-(--wui-color-accent)/70"></div>
                <div class="h-1.5 w-full rounded-full bg-(--wui-color-surface-secondary)"></div>
                <div class="h-1.5 w-2/3 rounded-full bg-(--wui-color-surface-secondary)"></div>
              </div>
              <div
                class="flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border border-(--wui-color-border)/60 bg-(--wui-color-surface) p-2 shadow-xs"
              >
                <span class="size-2.5 rounded-full bg-(--wui-color-accent)/25"></span>
                <span class="text-[10px] font-medium text-(--wui-color-text-secondary)">隔离视口</span>
              </div>
            </div>

            <div class="flex flex-1 flex-col gap-4 border-t border-(--wui-color-border)/45 pt-4">
              <div class="flex flex-col gap-1.5">
                <div class="flex items-baseline justify-between gap-2">
                  <h3 class="min-w-0 break-words text-[15px] font-semibold tracking-tight text-(--wui-color-text)">
                    @greypan/<wbr />codeblock-sandbox
                  </h3>
                  <span class="shrink-0 text-xs text-(--wui-color-text-tertiary)">3 篇文档</span>
                </div>
                <p class="m-0 text-xs leading-relaxed text-(--wui-color-text-secondary)">
                  在同源 iframe 里隔离运行文档示例，支持自动调高、主题同步、控制台转发和 Vite 按需分包。
                </p>
              </div>
              <div class="mt-auto flex flex-wrap items-center gap-1.5">
                <web-ui-button
                  variant="secondary"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/codeblock-sandbox/getting-started')"
                >
                  快速开始
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/codeblock-sandbox/host')"
                >
                  浏览文档
                </web-ui-button>
                <web-ui-button
                  variant="ghost"
                  size="32"
                  class="[--wui-button-cursor:pointer]"
                  @click="router.push('/codeblock-sandbox/changelog')"
                >
                  更新日志
                </web-ui-button>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section class="w-full text-left" aria-label="模块清单">
      <div class="mb-8 flex items-center justify-center gap-2 text-sm font-semibold text-(--wui-color-text-secondary)">
        <web-ui-icon :icon="lucideLayoutGrid"></web-ui-icon>
        模块清单
      </div>

      <div class="flex flex-col gap-12">
        <div v-for="group in moduleGroups" :key="group.id" class="flex flex-col gap-5">
          <div class="flex flex-col items-start gap-1.5">
            <div class="flex items-baseline gap-2.5">
              <h2 class="text-[20px] font-semibold tracking-tight text-(--wui-color-text)">{{ group.title }}</h2>
              <span v-if="group.id === 'js-kit'" class="text-xs text-(--wui-color-text-tertiary)">9 个模块</span>
              <span v-else class="text-xs text-(--wui-color-text-tertiary)">8 个模块</span>
            </div>
            <span class="text-xs text-(--wui-color-text-tertiary)">{{ group.description() }}</span>
          </div>

          <!-- 保证每张模块卡最小宽度 >= 250px，侧栏展开时自动减列不截断 -->
          <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,250px),1fr))] gap-5">
            <QuickLinkCard
              v-for="link in group.links"
              :key="link.path"
              :path="link.path"
              :label="link.label"
              :desc="link.desc()"
            />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
