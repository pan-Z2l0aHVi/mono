# codeblock-sandbox

框架无关的同源 `iframe` 代码块沙箱基础设施：

- **`.`（`src/index.ts`）**：浏览器 Host 无头状态机与双向握手协议，不拖入 Node/Vite 依赖。
- **`./client`（`src/client.ts`）**：沙箱 Guest 引导入口，显式导出 `mountSandboxClient`，无模块顶层自动执行副作用。
- **`./vite`（`src/vite.ts`）**：Node 侧 Vite 构建插件，工厂函数零副作用，静态扫描 `generatedDir` 中带 `sandbox` 标记的非衍生代码块并生成独立沙箱 HTML 入口。
