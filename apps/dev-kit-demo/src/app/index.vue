<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import {
  contentEndGutter,
  createDocSectionHashController,
  createInitialStaticDescriptionGuard,
  createVueRouterSectionHashReplace,
  DEFAULT_THEME_ACCENT,
  DOC_CONTENT_CLASS,
  GITHUB_LABEL,
  isNavActive,
  NAV_ITEM_CLASS,
  NAV_SECTION_TITLE_CLASS,
  openGithubRepo,
  webUiBackTopAriaLabel,
  webUiLayoutAriaLabels,
  scrollActiveSidebarLink,
  syncDocumentSeoMeta
} from '@greypan/doc-demo-kit'
import { lucideLanguages, lucideMoon, lucideSun, lucideSunMoon, lucideX } from '@greypan/icons/lucide'
import { octiconMarkGithub24 } from '@greypan/icons/octicon'
import type { WebUiEvent, WebUiLayout, WebUiSelect } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { useHead } from '@unhead/vue'
import {
  OverlayScrollbarsComponent,
  useOverlayScrollbars,
  type OverlayScrollbarsComponentRef
} from 'overlayscrollbars-vue'
import { storeToRefs } from 'pinia'
import { computed, onMounted, onScopeDispose, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { bootDegraded, currentLocale, loadDemoLocale, localePending } from '@/i18n/locale'
import { scrollSpyNavigationGuard } from '@/router/guards'
import { getNavSectionsFromRoutes } from '@/router/meta'
import { useUiStore } from '@/stores/ui'

import PreferencesPopover from './components/preferences-popover/index.vue'
import RouteProgressBar from './components/route-progress-bar/index.vue'
import Search from './components/search/index.vue'
import SidebarNavGroup from './components/sidebar-nav-group/index.vue'
import SidebarNavLink from './components/sidebar-nav-link/index.vue'
import { DEMO_FOCUS_RING_INSET_CLASS } from './focus-ring'
import { resolveDevKitRouteSeoMeta } from './seo-meta'

const ZH_LABEL = '简体中文'
const EN_LABEL = 'English'

const layoutAriaLabels = computed(() => webUiLayoutAriaLabels(currentLocale.value))
const backToTopAriaLabel = computed(() => webUiBackTopAriaLabel(currentLocale.value))

async function updateLocale(event: WebUiEvent<WebUiSelect, 'change'>) {
  const value = event.currentTarget.value
  if (value !== 'zh-CN' && value !== 'en') return
  event.currentTarget.value = currentLocale.value
  try {
    await loadDemoLocale(value)
  } catch (error) {
    console.error(error)
    toast.error('语言切换失败', { message: '请刷新页面后重试' })
  }
}

const ui = useUiStore()
onScopeDispose(ui.bindViewport())
const {
  mobile: isMobileSidebarViewport,
  appearance: themeAppearance,
  accent: themeAccent,
  onAccent: themeOnAccent,
  motion: themeMotion,
  sidebarCollapsed,
  sidebarOpen,
  sidebarWidth,
  navCollapsed,
  searchOpen
} = storeToRefs(ui)

const themeAccentStyle = computed(() =>
  themeAccent.value === DEFAULT_THEME_ACCENT
    ? undefined
    : {
        '--wui-color-accent': themeAccent.value,
        '--wui-color-on-accent': themeOnAccent.value
      }
)

// 将非默认强调色同步到 :root，保证传送到 body 的浮层（toast/dropdown/modal）继承一致的强调色；
// 默认蓝时移除 inline override，让 dark 模式继续走 web-ui-theme 内置暗色蓝 token。
watch(
  [themeAccent, themeOnAccent],
  ([accent, onAccent]) => {
    if (typeof document === 'undefined') return
    if (accent === DEFAULT_THEME_ACCENT) {
      document.documentElement.style.removeProperty('--wui-color-accent')
      document.documentElement.style.removeProperty('--wui-color-on-accent')
      return
    }
    document.documentElement.style.setProperty('--wui-color-accent', accent)
    document.documentElement.style.setProperty('--wui-color-on-accent', onAccent)
  },
  { immediate: true }
)

onScopeDispose(() => {
  if (typeof document === 'undefined') return
  document.documentElement.style.removeProperty('--wui-color-accent')
  document.documentElement.style.removeProperty('--wui-color-on-accent')
})

function updateLayoutEvent(
  event: WebUiEvent<WebUiLayout, 'sidebar-collapsed-change' | 'sidebar-open-change' | 'sidebar-width-change'>
) {
  ui.applyLayoutEvent(event)
}

function updateThemeAppearance(event: WebUiEvent<WebUiSelect, 'change'>) {
  ui.setAppearance(event.currentTarget.value)
}

function closeSidebar() {
  ui.closeSidebar()
}

const bannerVisible = ref(true)
const controlsRef = ref<HTMLElement | null>(null)
const preferencesPopoverRef = ref<InstanceType<typeof PreferencesPopover> | null>(null)

watch(searchOpen, open => {
  if (open) preferencesPopoverRef.value?.hide()
})
const docContentRef = ref<HTMLElement | null>(null)
const shellLayout = ref<WebUiLayout | null>(null)

const route = useRoute()
const router = useRouter()
const navSections = computed(() => getNavSectionsFromRoutes(router.getRoutes()))

const jsKitOpen = ref(false)
const browserKitOpen = ref(false)
const depsReloadOpen = ref(false)
const unpluginWebComponentsOpen = ref(false)
const codeblockSandboxOpen = ref(false)

const isJsKitActive = computed(() => route.path.startsWith('/js-kit/'))
const isBrowserKitActive = computed(() => route.path.startsWith('/browser-kit/'))
const isDepsReloadActive = computed(() => route.path.startsWith('/deps-reload/'))
const isUnpluginWebComponentsActive = computed(() => route.path.startsWith('/unplugin-web-components/'))
const isCodeblockSandboxActive = computed(() => route.path.startsWith('/codeblock-sandbox/'))

watch(
  () => route.path,
  path => {
    if (path.startsWith('/js-kit/')) jsKitOpen.value = true
    if (path.startsWith('/browser-kit/')) browserKitOpen.value = true
    if (path.startsWith('/deps-reload/')) depsReloadOpen.value = true
    if (path.startsWith('/unplugin-web-components/')) unpluginWebComponentsOpen.value = true
    if (path.startsWith('/codeblock-sandbox/')) codeblockSandboxOpen.value = true
  },
  { immediate: true }
)

const brandLogoWebpSrc = `${import.meta.env.BASE_URL}kit-transparent.webp`
const brandLogoSrc = `${import.meta.env.BASE_URL}kit-transparent.png`
const DEFAULT_ROBOTS = 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1'
const SITE_ORIGIN = (import.meta.env.VITE_SITE_ORIGIN || 'https://greypan.com').trim().replace(/\/+$/, '')
const isNotFoundRoute = computed(() => route.matched.some(record => record.path.includes(':all')))
const canonicalUrl = computed(() => {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
  const slug = route.path.replace(/^\/+/, '').replace(/\/+$/, '')
  return slug ? `${SITE_ORIGIN}${base}${slug}/` : `${SITE_ORIGIN}${base}home/`
})
const initialDescriptionGuard = createInitialStaticDescriptionGuard('zh-CN')
const resolvedSeoMeta = computed(() =>
  resolveDevKitRouteSeoMeta({
    path: route.path,
    locale: currentLocale.value,
    meta: route.meta,
    isNotFound: isNotFoundRoute.value
  })
)
useHead({
  titleTemplate: title => (title ? `${title} · Dev Kit` : 'Dev Kit'),
  link: () => (isNotFoundRoute.value ? [] : [{ rel: 'canonical', href: canonicalUrl.value }]),
  meta: [
    { property: 'og:url', content: canonicalUrl },
    { name: 'robots', content: () => (isNotFoundRoute.value ? 'noindex,follow' : DEFAULT_ROBOTS) }
  ]
})
function syncCurrentSeoMeta(titleOverride?: string) {
  if (route.matched.length === 0) return
  const seo = resolvedSeoMeta.value
  syncDocumentSeoMeta({
    title: titleOverride || seo.title,
    description: seo.description,
    preserveExistingDescription: initialDescriptionGuard.shouldPreserve(
      currentLocale.value,
      route.path,
      !isNotFoundRoute.value
    )
  })
}
watch([() => route.path, currentLocale, resolvedSeoMeta, isNotFoundRoute], () => {
  syncCurrentSeoMeta()
})
let lastObservedTitle = ''
let titleObserver: MutationObserver | null = null
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  titleObserver = new MutationObserver(() => {
    const renderedTitle = document.title.trim()
    if (renderedTitle && renderedTitle !== lastObservedTitle) {
      lastObservedTitle = renderedTitle
      syncCurrentSeoMeta(renderedTitle)
    }
  })
  const titleEl = document.head.querySelector('title')
  if (titleEl) {
    titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true })
  } else {
    titleObserver.observe(document.head, { childList: true })
  }
  onScopeDispose(() => {
    titleObserver?.disconnect()
    titleObserver = null
  })
}
const navSidebar = ref<OverlayScrollbarsComponentRef>()
const [initPageScrollbars] = useOverlayScrollbars({ options: appScrollbarsOptions })

watch(bootDegraded, degraded => {
  if (!degraded) return
  toast.warning('目标语种加载失败', { message: '已回退到默认语言' })
  bootDegraded.value = false
})

let pendingSidebarScrollRaf = 0

function scheduleSidebarScroll(block: 'center' | 'nearest') {
  cancelAnimationFrame(pendingSidebarScrollRaf)
  pendingSidebarScrollRaf = requestAnimationFrame(() => {
    scrollActiveSidebarLink(navSidebar.value, { block })
  })
}

watch(
  () => route.path,
  () => {
    scheduleSidebarScroll('nearest')
  }
)

const sectionHash = createDocSectionHashController({
  getContainer: () => docContentRef.value,
  replaceHash: createVueRouterSectionHashReplace(router, scrollSpyNavigationGuard)
})

watch(
  () => route.fullPath,
  () => {
    sectionHash.syncRoute()
  },
  { flush: 'post' }
)

let disposed = false

onMounted(async () => {
  initPageScrollbars(document.body)
  await router.isReady()
  if (disposed) return
  syncCurrentSeoMeta()
  scheduleSidebarScroll('center')
  sectionHash.start()
})

onUnmounted(() => {
  disposed = true
  cancelAnimationFrame(pendingSidebarScrollRaf)
  sectionHash.stop()
})
</script>

<template>
  <web-ui-theme :appearance="themeAppearance" :motion="themeMotion" :style="themeAccentStyle">
    <div class="min-h-screen bg-(--wui-color-page) text-(--wui-color-text)">
      <RouteProgressBar />
      <web-ui-layout
        ref="shellLayout"
        .ariaLabels="layoutAriaLabels"
        class="mobile:[--wui-layout-sidebar-content-padding:8px_20px_8px_8px] mobile:[--wui-layout-sidebar-radius:calc(18px_+_8px)]"
        header-glow
        sidebar-collapsible
        :mobile="isMobileSidebarViewport"
        :sidebarCollapsed="sidebarCollapsed"
        :sidebarOpen="sidebarOpen"
        :sidebarWidth="sidebarWidth"
        sidebar-resizable
        sidebar-min-width="120px"
        sidebar-max-width="400px"
        @sidebar-collapsed-change="updateLayoutEvent"
        @sidebar-open-change="updateLayoutEvent"
        @sidebar-width-change="updateLayoutEvent"
      >
        <div
          v-if="bannerVisible"
          slot="banner"
          class="grid grid-cols-[24px_minmax(0,1fr)_24px] items-center gap-2 bg-[color-mix(in_srgb,var(--wui-color-accent)_10%,var(--wui-color-page))] px-3 py-1.5 text-xs text-(--wui-color-accent) sm:px-4 sm:py-2 sm:text-sm"
        >
          <web-ui-button
            class="col-start-2 row-start-1 justify-self-center [--wui-button-color:var(--wui-color-accent)] [--wui-button-cursor:pointer] [--wui-font-size:12px] sm:[--wui-font-size:14px]"
            size="24"
            variant="ghost"
            @click="router.push('/codeblock-sandbox/getting-started')"
          >
            新增 codeblock-sandbox · 快速开始 →
          </web-ui-button>
          <web-ui-button
            class="col-start-3 row-start-1 justify-self-end"
            size="24"
            icon
            variant="ghost"
            aria-label="关闭横幅"
            @click="bannerVisible = false"
          >
            <web-ui-icon class="text-(--wui-color-accent)" :icon="lucideX"></web-ui-icon>
          </web-ui-button>
        </div>

        <div
          slot="header"
          class="@container/header flex h-full w-full items-center justify-end gap-2 px-4 py-2 mobile:w-auto mobile:flex-1 mobile:min-w-0 mobile:gap-1.5 mobile:pl-1 mobile:pr-2 mobile:py-2"
        >
          <div ref="controlsRef" class="flex min-w-0 items-center gap-2 @max-xs/header:gap-1 @max-2xs/header:gap-0">
            <div
              :class="
                searchOpen
                  ? 'flex items-center gap-2 mobile:hidden'
                  : 'flex items-center gap-2 @max-xs/header:gap-1 @max-2xs/header:gap-0'
              "
            >
              <web-ui-button
                icon
                variant="ghost"
                class="[--wui-button-cursor:pointer]"
                :aria-label="GITHUB_LABEL"
                @click="openGithubRepo"
              >
                <web-ui-icon :icon="octiconMarkGithub24" :size="18" aria-hidden="true"></web-ui-icon>
              </web-ui-button>
              <web-ui-select
                icon
                :value="currentLocale"
                :disabled="localePending"
                :aria-busy="localePending"
                aria-label="全局语言"
                @change="updateLocale"
              >
                <web-ui-icon slot="trigger" :icon="lucideLanguages" :size="18"></web-ui-icon>
                <web-ui-option value="zh-CN" :label="ZH_LABEL">{{ ZH_LABEL }}</web-ui-option>
                <web-ui-option value="en" :label="EN_LABEL">{{ EN_LABEL }}</web-ui-option>
              </web-ui-select>
              <web-ui-select
                icon
                :value="themeAppearance"
                placement="bottom"
                aria-label="全局主题"
                @change="updateThemeAppearance"
              >
                <web-ui-icon
                  slot="trigger"
                  :icon="
                    themeAppearance === 'light' ? lucideSun : themeAppearance === 'dark' ? lucideMoon : lucideSunMoon
                  "
                  :size="18"
                ></web-ui-icon>
                <web-ui-option value="light" label="浅色模式">浅色模式</web-ui-option>
                <web-ui-option value="dark" label="深色模式">深色模式</web-ui-option>
                <web-ui-option value="system" label="跟随系统">跟随系统</web-ui-option>
              </web-ui-select>
              <PreferencesPopover
                ref="preferencesPopoverRef"
                :accent="themeAccent"
                :motion="themeMotion"
                @accent-change="ui.setAccent"
                @motion-change="ui.setMotion"
              />
              <span v-if="localePending" class="sr-only" role="status">正在加载语言</span>
            </div>
            <Search :open="searchOpen" :controls="controlsRef" @update:open="ui.setSearchOpen" />
          </div>
        </div>

        <div slot="sidebar" class="relative z-20 flex h-full min-h-0 flex-col" aria-label="应用导航">
          <div class="shrink-0 px-2 pt-2 pb-1 mobile:px-0 mobile:pt-0">
            <web-ui-tooltip v-if="navCollapsed" portal placement="right" content="Dev Kit">
              <RouterLink
                to="/home"
                data-brand-masthead
                :class="['flex w-9 items-center rounded-xl px-2 py-2', DEMO_FOCUS_RING_INSET_CLASS]"
                aria-label="Dev Kit"
                @click="closeSidebar"
              >
                <picture class="shrink-0"
                  ><source :srcset="brandLogoWebpSrc" type="image/webp" />
                  <img :src="brandLogoSrc" alt="" width="20" height="20" class="h-5 w-5 shrink-0 object-contain"
                /></picture>
              </RouterLink>
            </web-ui-tooltip>
            <RouterLink
              v-else
              to="/home"
              data-brand-masthead
              :class="[
                'flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-semibold text-(--wui-color-text)',
                DEMO_FOCUS_RING_INSET_CLASS
              ]"
              @click="closeSidebar"
            >
              <picture class="shrink-0"
                ><source :srcset="brandLogoWebpSrc" type="image/webp" />
                <img :src="brandLogoSrc" alt="" width="20" height="20" class="h-5 w-5 shrink-0 object-contain"
              /></picture>
              <span class="truncate">Dev Kit</span>
            </RouterLink>
          </div>
          <OverlayScrollbarsComponent
            ref="navSidebar"
            :options="appScrollbarsOptions"
            class="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2 mobile:px-0 mobile:pb-0"
          >
            <nav class="grid min-w-0 grid-cols-1 gap-1" aria-label="主导航">
              <SidebarNavLink
                to="/home"
                label="总览"
                :active="isNavActive(route.path, '/home')"
                :collapsed="navCollapsed"
                :item-class="NAV_ITEM_CLASS"
                :title="navCollapsed ? undefined : '总览'"
                @navigate="closeSidebar"
              />

              <div role="group" aria-labelledby="nav-section-utils" class="grid min-w-0 grid-cols-1 gap-1">
                <h2 id="nav-section-utils" :class="[NAV_SECTION_TITLE_CLASS, navCollapsed ? 'sr-only' : '']">工具库</h2>
                <SidebarNavGroup
                  v-model:open="jsKitOpen"
                  group-id="js-kit"
                  label="js-kit"
                  :active="isJsKitActive"
                  :collapsed="navCollapsed"
                  :item-class="NAV_ITEM_CLASS"
                >
                  <SidebarNavLink
                    to="/js-kit/getting-started"
                    label="快速开始"
                    :active="isNavActive(route.path, '/js-kit/getting-started')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    to="/js-kit/changelog"
                    label="更新日志"
                    :active="isNavActive(route.path, '/js-kit/changelog')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    v-for="item in navSections['js-kit'].items"
                    :key="item.path"
                    :to="item.path"
                    :label="item.label"
                    :active="isNavActive(route.path, item.path)"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                </SidebarNavGroup>

                <SidebarNavGroup
                  v-model:open="browserKitOpen"
                  group-id="browser-kit"
                  label="browser-kit"
                  :active="isBrowserKitActive"
                  :collapsed="navCollapsed"
                  :item-class="NAV_ITEM_CLASS"
                >
                  <SidebarNavLink
                    to="/browser-kit/getting-started"
                    label="快速开始"
                    :active="isNavActive(route.path, '/browser-kit/getting-started')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    to="/browser-kit/changelog"
                    label="更新日志"
                    :active="isNavActive(route.path, '/browser-kit/changelog')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    v-for="item in navSections['browser-kit'].items"
                    :key="item.path"
                    :to="item.path"
                    :label="item.label"
                    :active="isNavActive(route.path, item.path)"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                </SidebarNavGroup>
              </div>

              <div role="group" aria-labelledby="nav-section-plugins" class="grid min-w-0 grid-cols-1 gap-1">
                <h2 id="nav-section-plugins" :class="[NAV_SECTION_TITLE_CLASS, navCollapsed ? 'sr-only' : '']">
                  构建插件
                </h2>
                <SidebarNavGroup
                  v-model:open="depsReloadOpen"
                  group-id="deps-reload"
                  label="deps-reload"
                  :active="isDepsReloadActive"
                  :collapsed="navCollapsed"
                  :item-class="NAV_ITEM_CLASS"
                >
                  <SidebarNavLink
                    to="/deps-reload/getting-started"
                    label="快速开始"
                    :active="isNavActive(route.path, '/deps-reload/getting-started')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    to="/deps-reload/changelog"
                    label="更新日志"
                    :active="isNavActive(route.path, '/deps-reload/changelog')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    v-for="item in navSections['deps-reload'].items"
                    :key="item.path"
                    :to="item.path"
                    :label="item.label"
                    :active="isNavActive(route.path, item.path)"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                </SidebarNavGroup>

                <SidebarNavGroup
                  v-model:open="unpluginWebComponentsOpen"
                  group-id="unplugin-web-components"
                  label="unplugin-web-components"
                  :active="isUnpluginWebComponentsActive"
                  :collapsed="navCollapsed"
                  :item-class="NAV_ITEM_CLASS"
                >
                  <SidebarNavLink
                    to="/unplugin-web-components/getting-started"
                    label="快速开始"
                    :active="isNavActive(route.path, '/unplugin-web-components/getting-started')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    to="/unplugin-web-components/changelog"
                    label="更新日志"
                    :active="isNavActive(route.path, '/unplugin-web-components/changelog')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    v-for="item in navSections['unplugin-web-components'].items"
                    :key="item.path"
                    :to="item.path"
                    :label="item.label"
                    :active="isNavActive(route.path, item.path)"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                </SidebarNavGroup>

                <SidebarNavGroup
                  v-model:open="codeblockSandboxOpen"
                  group-id="codeblock-sandbox"
                  label="codeblock-sandbox"
                  :active="isCodeblockSandboxActive"
                  :collapsed="navCollapsed"
                  :item-class="NAV_ITEM_CLASS"
                >
                  <SidebarNavLink
                    to="/codeblock-sandbox/getting-started"
                    label="快速开始"
                    :active="isNavActive(route.path, '/codeblock-sandbox/getting-started')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    to="/codeblock-sandbox/changelog"
                    label="更新日志"
                    :active="isNavActive(route.path, '/codeblock-sandbox/changelog')"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                  <SidebarNavLink
                    v-for="item in navSections['codeblock-sandbox'].items"
                    :key="item.path"
                    :to="item.path"
                    :label="item.label"
                    :active="isNavActive(route.path, item.path)"
                    :collapsed="navCollapsed"
                    :item-class="NAV_ITEM_CLASS"
                    @navigate="closeSidebar"
                  />
                </SidebarNavGroup>
              </div>
            </nav>
          </OverlayScrollbarsComponent>
        </div>

        <div
          ref="docContentRef"
          :class="DOC_CONTENT_CLASS"
          :style="{ '--demo-content-end-gutter': contentEndGutter(sidebarWidth, navCollapsed) }"
        >
          <RouterView v-slot="{ Component, route: currentRoute }">
            <KeepAlive>
              <component :is="Component" v-if="currentRoute.meta.keepAlive" :key="currentRoute.path" />
            </KeepAlive>
            <component :is="Component" v-if="!currentRoute.meta.keepAlive" :key="currentRoute.path" />
          </RouterView>
        </div>
      </web-ui-layout>
      <web-ui-back-top :aria-label="backToTopAriaLabel"></web-ui-back-top>
    </div>
  </web-ui-theme>
</template>
