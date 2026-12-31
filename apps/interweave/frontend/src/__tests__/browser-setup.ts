import { afterEach, beforeEach } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'

import { waitForDigitFont } from '@/utils/digit-font'

const defaultViewport = { width: window.innerWidth, height: window.innerHeight }

// 所有浏览器用例统一等数字字体加载完成（含超时兜底），避免布局断言命中加载前后两套度量。
beforeEach(async () => {
  await waitForDigitFont()
})

// 仅在用例实际改过视口时还原，避免跨用例视口污染与无谓的 page.viewport IPC。
afterEach(async () => {
  if (window.innerWidth !== defaultViewport.width || window.innerHeight !== defaultViewport.height) {
    await page.viewport(defaultViewport.width, defaultViewport.height)
  }
})
