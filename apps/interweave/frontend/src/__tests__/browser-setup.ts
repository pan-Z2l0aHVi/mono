import { afterEach } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'

const defaultViewport = { width: window.innerWidth, height: window.innerHeight }

// 仅在用例实际改过视口时还原，避免跨用例视口污染与无谓的 page.viewport IPC。
afterEach(async () => {
  if (window.innerWidth !== defaultViewport.width || window.innerHeight !== defaultViewport.height) {
    await page.viewport(defaultViewport.width, defaultViewport.height)
  }
})
