# codeblock-sandbox

框架无关的同源 `iframe` 代码块沙箱公开 npm 包，采用四层 SDK 架构与 `@greypan/js-kit` `definePlugin` 插件体系：

- **`./core`（`src/core/`）**：平台无关协议核（消息守卫、URL 参数编解码、高度钳制、安全 console 序列化）。
- **`.`（`src/index.ts` → `src/host/`）**：Host 浏览器 SDK（`createSandboxHost` 深门面、`defineSandboxHost` 组合器、`attach(frame)` 单一绑定状态机、`withAutoHeight`、`withLoadTimeout`、`withHostConsoleBridge`）。
- **`./client`（`src/client/`）**：Guest iframe 运行时（`mountSandboxClient` 深门面、`defineSandboxClient` 组合器、`withClientConsoleBridge`），延迟至模块加载完成后上报 `ready`。
- **`./vite`（`src/vite/`）**：Node 侧 Vite 构建插件，工厂函数零副作用，支持自定义 `entries` 与 `*.meta.js` 扫描、按需分包与 `clientEntry` 路径规范化。
