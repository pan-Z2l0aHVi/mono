# codeblock-sandbox

框架无关的同源 `iframe` 代码块沙箱公开包。

- **入口运行时边界**：`./core` 保持平台无关（无 DOM 与 Node 依赖）；`.`（Host）与 `./client`（Guest）仅限浏览器运行时；`./vite` 插件工厂保持零副作用。
- **插件组合与就绪时序**：Host 与 Client 能力通过 `@greypan/js-kit` 的 `definePlugin` 组合扩展；Guest 延迟至目标模块加载完成后上报 `ready`，Host `attach(frame)` 保持单一绑定状态机。
