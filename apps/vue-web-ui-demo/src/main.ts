import '@/assets/global.css'
import '@/locales/main.loader.js'
import 'virtual:mdm-theme.css'

import { DOC_HEADING_SCROLL_MARGIN } from '@greypan/doc-demo-kit'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createHead } from '@unhead/vue/client'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { handleHotUpdate, routes } from 'vue-router/auto-routes'

import BootError from '@/app/boot-error.vue'
import App from '@/app/index.vue'
import { bootstrapLocale, bootDegraded, loadShellLocale } from '@/i18n/locale'
import { installRouteGuards } from '@/router/guards'
import { routeProgress } from '@/router/progress'
import { queryClient } from '@/router/query-client'

// GitHub Pages 子路径 SPA
// 通过其根 404 页面在 `redirect` 中保留了未匹配的 history 路由。
// 在 Vue 路由器读取浏览器位置之前替换。
if (import.meta.env.PROD) {
  const redirectedRoute = new URLSearchParams(window.location.search).get('redirect')
  if (redirectedRoute?.startsWith('/')) {
    const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
    window.history.replaceState(null, '', `${basePath}${redirectedRoute}`)
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  // 与 react demo 的 scrollRestoration: true 对齐：前进后退还原本页位置，其余进入新页面都从顶部开始。
  scrollBehavior(to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    // 标题 permalink 是页内 hash 导航：交给路由滚动到目标，并留出吸顶 header 的高度；
    // 不处理 hash 会被下面这行统一滚回页首，点击锚点看起来毫无反应。
    if (to.hash) return { el: to.hash, top: DOC_HEADING_SCROLL_MARGIN }
    return { top: 0 }
  }
})

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    /** 为 true 时在 RouterView 的 KeepAlive 中缓存该路由视图实例。 */
    keepAlive?: boolean
  }
}
if (import.meta.hot) {
  handleHotUpdate(router)
}

// 守卫在 use(router) 之前注册：初始导航也走同一套延迟跳转与进度收口。
installRouteGuards(router, queryClient, routeProgress)

// 首帧只等源语种 catalog：文档与目标语种在挂载后补载（见下方 bootstrapLocale），避免整页
// 空白等英文包。只有源语种也加载失败、壳无法渲染时才落到启动错误页。
const shellReady = await loadShellLocale().then(
  () => true,
  error => {
    console.error('Language initialization failed', error)
    createApp(BootError).mount('#app')
    return false
  }
)

if (shellReady) {
  createApp(App).use(createPinia()).use(VueQueryPlugin, { queryClient }).use(router).use(createHead()).mount('#app')
  void bootstrapLocale().then(
    initial => {
      bootDegraded.value = initial.degraded
      if (initial.degraded) console.warn('Preferred language unavailable', initial.error)
    },
    error => {
      // 壳已按默认语种渲染：目标语种失败也只降级提示，不再撤下页面。
      console.error('Language initialization failed', error)
      bootDegraded.value = true
    }
  )
}
