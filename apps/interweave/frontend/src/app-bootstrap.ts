// 为不经过 index.html 的 Vitest（jsdom / browser）环境兜底置空 ScrollTimeline；生产与开发主路径由 index.html <head> 中的同步经典脚本保证（见 scroll-timeline-guard.ts 双路径说明）。
import './scroll-timeline-guard'
import '@/assets/global.css'

import { VueQueryPlugin } from '@tanstack/vue-query'
import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import { handleHotUpdate, routes } from 'vue-router/auto-routes'

import App from '@/app/index.vue'
import { installHistoryNav } from '@/composables/use-history-nav'
import { installRouteGuards } from '@/router/guards'
import { routeProgress } from '@/router/progress'
import { queryClient } from '@/router/query-client'
import { waitForRuntimeConfig } from '@/services/runtime'
import { pinia } from '@/stores'
import { waitForDigitFont } from '@/utils/digit-font'

export function mountMainApp(): void {
  // file-based 路由表是虚拟模块，dev 下新增或改名 `src/pages/**` 后要把新表灌进 router。
  const router = createRouter({
    history: createWebHashHistory(),
    routes: [
      {
        path: '/',
        redirect: '/library'
      },
      ...routes
    ]
  })

  if (import.meta.hot) {
    handleHotUpdate(router)
  }

  // 守卫在 use(router) 之前注册：初始导航与后续切换统一走延迟跳转与进度收口。
  installRouteGuards(router, queryClient, routeProgress)
  installHistoryNav()

  /*
   * 首次渲染挡在 runtime core 注入之后。
   *
   * 平台、flags 与 bindings 都是注入之后才可信的进程事实：先渲染再补，轻则布局跳变
   * （macOS 给红绿灯留的顶部空间恰好在 header 上），重则启动期的桥接调用直接失败。
   * 挡住这一次，壳里读到的平台就是终值。纯浏览器预览没有注入，超时后照常放行。
   *
   * 数字字体与 runtime config 并行预热：等字体就绪再挂载，避免首帧数字先按系统字体排一遍。
   */
  void Promise.all([waitForRuntimeConfig(), waitForDigitFont()]).then(([ready]) => {
    if (!ready) console.warn('interweave: Wails runtime 未注入，按浏览器预览启动')
    createApp(App).use(pinia).use(VueQueryPlugin, { queryClient }).use(router).mount('#app')
  })
}
