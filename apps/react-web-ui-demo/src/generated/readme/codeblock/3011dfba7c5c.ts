import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...withoutIconOptimizeDeps(webUiOptimizeDeps)] },
  plugins: [iconsDevPlugin()]
})
