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
  isComponentGroupActive,
  isNavActive,
  NAV_ITEM_CLASS,
  NAV_SECTION_TITLE_CLASS,
  openGithubRepo,
  webUiBackTopAriaLabel,
  webUiLayoutAriaLabels,
  resolveWebUiRouteSeoDescription,
  scrollActiveSidebarLink,
  syncDocumentSeoMeta
} from '@greypan/doc-demo-kit'
import {
  COMPONENT_SUBDOC_CATALOG,
  findComponentRoute,
  findComponentSubdoc,
  NAV_SECTIONS
} from '@greypan/doc-demo-kit/web-ui-catalog'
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
import { useUiStore } from '@/stores/ui'

import PreferencesPopover from './components/preferences-popover/index.vue'
import RouteProgressBar from './components/route-progress-bar/index.vue'
import Search from './components/search/index.vue'
import SidebarComponentItem from './components/sidebar-component-item/index.vue'
import SidebarNavLink from './components/sidebar-nav-link/index.vue'
import { DEMO_FOCUS_RING_INSET_CLASS } from './focus-ring'

const ZH_LABEL = '简体中文'
const EN_LABEL = 'English'

const layoutAriaLabels = computed(() => webUiLayoutAriaLabels(currentLocale.value))
const backToTopAriaLabel = computed(() => webUiBackTopAriaLabel(currentLocale.value))

async function updateLocale(event: WebUiEvent<WebUiSelect, 'change'>) {
  const value = event.currentTarget.value
  if (value !== 'zh-CN' && value !== 'en') return
  // 选择器是受控宿主，准备期间及失败后保持已提交值。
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
  motion: themeMotion,
  accent: themeAccent,
  onAccent: themeOnAccent,
  sidebarCollapsed,
  sidebarOpen,
  sidebarWidth,
  navCollapsed,
  searchOpen
} = storeToRefs(ui)

// layout 的三个 sidebar 事件统一交给 shell 状态机：事件过滤（只采信自己层的冒泡）与提交都在 kit。
function updateLayoutEvent(
  event: WebUiEvent<WebUiLayout, 'sidebar-collapsed-change' | 'sidebar-open-change' | 'sidebar-width-change'>
) {
  ui.applyLayoutEvent(event)
}

// 校验与持久化都在 shell 状态机：非法值静默忽略，受控宿主保持已提交值。
function updateThemeAppearance(event: WebUiEvent<WebUiSelect, 'change'>) {
  ui.setAppearance(event.currentTarget.value)
}

const themeAccentStyle = computed(() => {
  if (themeAccent.value === DEFAULT_THEME_ACCENT) return undefined
  return {
    '--wui-color-accent': themeAccent.value,
    '--wui-color-on-accent': themeOnAccent.value
  }
})

watch(
  [themeAccent, themeOnAccent],
  ([accent, onAccent]) => {
    const rootStyle = document.documentElement.style
    if (accent === DEFAULT_THEME_ACCENT) {
      rootStyle.removeProperty('--wui-color-accent')
      rootStyle.removeProperty('--wui-color-on-accent')
    } else {
      rootStyle.setProperty('--wui-color-accent', accent)
      rootStyle.setProperty('--wui-color-on-accent', onAccent)
    }
  },
  { immediate: true }
)

onScopeDispose(() => {
  document.documentElement.style.removeProperty('--wui-color-accent')
  document.documentElement.style.removeProperty('--wui-color-on-accent')
})

/** 导航后收起移动端 drawer；回写经 shell 状态机，模板里的快照是只读派生。 */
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

const brandLogoWebpSrc = `${import.meta.env.BASE_URL}bo-transparent.webp`
const brandLogoSrc = `${import.meta.env.BASE_URL}bo-transparent.png`
const isKnownRoute = computed(() => {
  if (route.meta.title) return true
  const slug =
    'component' in route.params && typeof route.params.component === 'string' ? route.params.component : undefined
  const subdoc = 'subdoc' in route.params && typeof route.params.subdoc === 'string' ? route.params.subdoc : undefined
  if (slug && subdoc) return Boolean(findComponentSubdoc(slug, subdoc))
  if (slug) return Boolean(findComponentRoute(slug))
  return false
})
const DEFAULT_ROBOTS = 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1'
const SITE_ORIGIN = (import.meta.env.VITE_SITE_ORIGIN || 'https://greypan.com').trim().replace(/\/+$/, '')
const routeSeoInfo = computed(() => {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
  const componentSlug =
    'component' in route.params && typeof route.params.component === 'string' ? route.params.component : undefined
  const subdocSlug =
    'subdoc' in route.params && typeof route.params.subdoc === 'string' ? route.params.subdoc : undefined
  if (componentSlug && subdocSlug) {
    const meta = COMPONENT_SUBDOC_CATALOG.find(item => item.slug === subdocSlug)
    if (meta && meta.canonicalParent !== componentSlug) {
      return {
        canonicalUrl: `${SITE_ORIGIN}${base}components/${meta.canonicalParent}/${meta.slug}/`,
        isAlias: true
      }
    }
  }
  const slug = route.path.replace(/^\/+/, '').replace(/\/+$/, '')
  return {
    canonicalUrl: slug ? `${SITE_ORIGIN}${base}${slug}/` : `${SITE_ORIGIN}${base}home/`,
    isAlias: false
  }
})

const resolvedPageTitle = computed(() => {
  if (route.meta.title === 'Home') return currentLocale.value === 'en' ? 'Home' : '首页'
  if (route.meta.title === 'Components') return currentLocale.value === 'en' ? 'Components' : '组件总览'
  if (route.meta.title) return route.meta.title
  const slug =
    'component' in route.params && typeof route.params.component === 'string' ? route.params.component : undefined
  const subdoc = 'subdoc' in route.params && typeof route.params.subdoc === 'string' ? route.params.subdoc : undefined
  if (slug && subdoc) {
    const entry = findComponentSubdoc(slug, subdoc)
    if (entry) return entry.title
  } else if (slug) {
    const entry = findComponentRoute(slug)
    if (entry) return entry.title
  }
  return currentLocale.value === 'en' ? 'Page Not Found' : '页面未找到'
})
const resolvedFullTitle = computed(() =>
  resolvedPageTitle.value ? `${resolvedPageTitle.value} · Web UI (Vue)` : 'Web UI (Vue)'
)
const initialDescriptionGuard = createInitialStaticDescriptionGuard('zh-CN')

useHead({
  title: () => resolvedPageTitle.value,
  titleTemplate: title => (title ? `${title} · Web UI (Vue)` : 'Web UI (Vue)'),
  link: () => (isKnownRoute.value ? [{ rel: 'canonical', href: routeSeoInfo.value.canonicalUrl }] : []),
  meta: [
    { property: 'og:url', content: () => routeSeoInfo.value.canonicalUrl },
    {
      name: 'robots',
      content: () => (isKnownRoute.value && !routeSeoInfo.value.isAlias ? DEFAULT_ROBOTS : 'noindex,follow')
    }
  ]
})
function syncCurrentSeoMeta() {
  if (route.matched.length === 0) return
  const componentSlug =
    'component' in route.params && typeof route.params.component === 'string' ? route.params.component : undefined
  const subdocSlug =
    'subdoc' in route.params && typeof route.params.subdoc === 'string' ? route.params.subdoc : undefined
  const description = resolveWebUiRouteSeoDescription({
    framework: 'Vue 3',
    locale: currentLocale.value,
    pathname: route.path,
    componentSlug,
    subdocSlug
  })
  syncDocumentSeoMeta({
    title: resolvedFullTitle.value,
    description,
    preserveExistingDescription: initialDescriptionGuard.shouldPreserve(
      currentLocale.value,
      route.path,
      isKnownRoute.value
    )
  })
}
watch([() => route.path, currentLocale, resolvedFullTitle, isKnownRoute], () => {
  syncCurrentSeoMeta()
})
watch(
  isKnownRoute,
  known => {
    if (!known && typeof document !== 'undefined') {
      document.head.querySelector('link[rel="canonical"]')?.remove()
    }
  },
  { immediate: true }
)
const navSidebar = ref<OverlayScrollbarsComponentRef>()

const expandedGroups = ref<Record<string, boolean>>({})

function ensureActiveGroupExpanded(pathname: string) {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (isComponentGroupActive(pathname, item.path)) {
        if (!expandedGroups.value[item.path]) {
          expandedGroups.value = { ...expandedGroups.value, [item.path]: true }
        }
        return
      }
    }
  }
}

function toggleGroup(path: string, open: boolean) {
  expandedGroups.value = { ...expandedGroups.value, [path]: open }
}

// 整页 scrollbar 接管的是 document 的滚动元素，不是某个 DOM 容器，所以没有可渲染的宿主元素，
// 只能直接初始化 body。
const [initPageScrollbars] = useOverlayScrollbars({ options: appScrollbarsOptions })

// 目标语种与文档在挂载后补载，降级可能晚于 onMounted：用 watch 才不会漏掉提示。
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
  path => {
    ensureActiveGroupExpanded(path)
    scheduleSidebarScroll('nearest')
  }
)

ensureActiveGroupExpanded(route.path)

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
      <!--
        Boolean 动态绑定走 camelCase Property（Vue 对已存在的属性名直接写 DOM property）。
        kebab-case（:sidebar-collapsed）会写字符串 attribute，布尔属性存在即 true，无法表达 false。
      -->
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
            @click="router.push('/changelog')"
          >
            Web UI Vue 3 · 查看更新日志 →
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
        <!--
          移动端靠 flex-1 + min-w-0 在 layout header 内自适应剩余宽度，避免 100vw 遇滚动条裁切；
          纵向内边距与 layout 的 `.mobile-toggle` 上间距（8px）一致，右侧控件与切换按钮同高对齐。
        -->
        <div
          slot="header"
          class="@container/header flex h-full w-full items-center justify-end gap-2 px-4 py-2 mobile:w-auto mobile:flex-1 mobile:min-w-0 mobile:gap-1.5 mobile:pl-1 mobile:pr-2 mobile:py-2"
        >
          <!-- 搜索框与同级控件同属一个搜索上下文容器：按在簇里时不收起搜索框。 -->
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
                <!-- 外观名称由 Wuchale 壳文案统一翻译成 Light / Dark。 -->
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
            <web-ui-tooltip v-if="navCollapsed" portal placement="right" content="Web UI · Vue">
              <RouterLink
                to="/home"
                data-brand-masthead
                :class="[DEMO_FOCUS_RING_INSET_CLASS, 'flex w-9 items-center rounded-xl px-2 py-2']"
                aria-label="Web UI · Vue"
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
                DEMO_FOCUS_RING_INSET_CLASS,
                'flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-semibold text-(--wui-color-text)'
              ]"
              @click="closeSidebar"
            >
              <picture class="shrink-0"
                ><source :srcset="brandLogoWebpSrc" type="image/webp" />
                <img :src="brandLogoSrc" alt="" width="20" height="20" class="h-5 w-5 shrink-0 object-contain"
              /></picture>
              <span class="truncate">Web UI</span>
              <span class="text-xs font-normal text-(--wui-color-text-secondary)">Vue</span>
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
                label="首页"
                :active="isNavActive(route.path, '/home')"
                :collapsed="navCollapsed"
                :item-class="NAV_ITEM_CLASS"
                :title="navCollapsed ? undefined : '首页'"
                @navigate="closeSidebar"
              />
              <SidebarNavLink
                to="/components"
                label="组件总览"
                :active="isNavActive(route.path, '/components')"
                :collapsed="navCollapsed"
                :item-class="NAV_ITEM_CLASS"
                :title="navCollapsed ? undefined : '组件总览'"
                @navigate="closeSidebar"
              />
              <SidebarNavLink
                to="/getting-started"
                label="快速开始"
                :active="isNavActive(route.path, '/getting-started')"
                :collapsed="navCollapsed"
                :item-class="NAV_ITEM_CLASS"
                :title="navCollapsed ? undefined : '快速开始'"
                @navigate="closeSidebar"
              />
              <SidebarNavLink
                to="/changelog"
                label="更新日志"
                :active="isNavActive(route.path, '/changelog')"
                :collapsed="navCollapsed"
                :item-class="NAV_ITEM_CLASS"
                :title="navCollapsed ? undefined : '更新日志'"
                @navigate="closeSidebar"
              />
              <div
                v-for="(section, index) in NAV_SECTIONS"
                :key="section.id"
                role="group"
                :aria-labelledby="`nav-section-${section.id}`"
                class="grid gap-1"
              >
                <div
                  v-if="navCollapsed && index > 0"
                  class="mx-2 my-1 h-px bg-(--wui-color-border)"
                  aria-hidden="true"
                ></div>
                <h2 :id="`nav-section-${section.id}`" :class="[NAV_SECTION_TITLE_CLASS, navCollapsed ? 'sr-only' : '']">
                  <template v-if="section.id === 'general'">通用</template>
                  <template v-else-if="section.id === 'layout'">布局</template>
                  <template v-else-if="section.id === 'form'">表单</template>
                  <template v-else-if="section.id === 'display'">展示</template>
                  <template v-else>反馈</template>
                </h2>
                <SidebarComponentItem
                  v-for="item in section.items"
                  :key="item.path"
                  :item="item"
                  :pathname="route.path"
                  :collapsed="navCollapsed"
                  :expanded="Boolean(expandedGroups[item.path])"
                  :item-class="NAV_ITEM_CLASS"
                  @toggle="toggleGroup"
                  @navigate="closeSidebar"
                />
              </div>
            </nav>
          </OverlayScrollbarsComponent>
        </div>
        <div
          ref="docContentRef"
          :class="DOC_CONTENT_CLASS"
          :style="{ '--demo-content-end-gutter': contentEndGutter(sidebarWidth, navCollapsed) }"
        >
          <!-- 正文 gutter 归 shell 所有：web-ui-layout 的 main 不带 padding，逐页加会漏页。 -->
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
