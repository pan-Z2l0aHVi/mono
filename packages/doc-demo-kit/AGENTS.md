# doc-demo-kit

各文档 demo 共享的通用文档运行时；宿主保留框架绑定、视图组件与中文文案（wuchale 只扫宿主 `src`）。

- **站点业务隔离**：根入口 `.` 保持站点无关；`web-ui` 文档站专属的组件目录、路由映射与搜索索引归 `./web-ui-catalog`，避免回流根入口。
- **浏览器 / Node 入口与 tsconfig 边界**：浏览器入口由 `tsconfig.app.json` 检查，只引用浏览器侧契约（`@greypan/md-to-meta` 仅走浏览器安全子路径 `./contract`、`./scrollable-table`，防拖入 `./node` / `./vite` 的 shiki/tinyglobby）；Node 专属入口由 `tsconfig.node.json` 检查，不进入浏览器模块图。
- **Tailwind `@source`**：Tailwind 自动源检测止步于 workspace 边界，宿主须在各自 `global.css` 用 `@source` 显式登记本包 `src`。
- **语料注入与对齐**：语料目录由各宿主注入 `./testing`，不硬编码仓库路径；跨 demo 对齐由根 `pnpm run check-generated-parity` 守护。
