/// <reference types="vite-plus/client" />
/// <reference types="@greypan/web-ui/types/react" />

// loader 由 wuchale 在 Vite 启动时生成；tsc/vp check 先于 Vite 运行，只声明这个 side-effect 入口。
declare module '@/locales/main.loader.js' {}
