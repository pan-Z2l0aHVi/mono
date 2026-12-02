# ADR-0001: 统一构建工具链与本地 POSIX 边界

- **Date**: 2026-07-21
- **Status**: 已接受

## 背景

库包和应用需要不同的构建产物，但应共享开发、测试和代码质量工具；同时多语言工具链（Node、pnpm、Go、Wails CLI）需要一致的本地与 CI 边界。

## 决策

- **Web 构建与质量统一入口**：Web workspace 使用 Vite Plus（`vp`）统一承担构建、开发、测试、lint 与格式化。库包使用 `vp pack` 生成 JavaScript 与声明文件，应用使用 `vp build`；Go 代码使用 Go 工具链。
- **Workspace 依赖保持 external**：库包的 workspace 依赖在打包时保持 external，使消费者加载各自依赖实例并在开发期直接观察上游变化。
- **本地仅面向 POSIX + `mise` 统一管理**：本地开发环境仅面向 POSIX（macOS / Linux），通过 [`.mise.toml`](../../.mise.toml) 以 `mise` 统一管理 Node、pnpm、Go 与 Wails CLI 及共享缓存环境；仓库维护脚本、POSIX 软链布局与命令行包装约定均以 POSIX 为前提。CI 仍保留 Windows 平台的 Wails 应用打包产物。

## 后果

- 统一入口减少重复配置；不同产物仍需按包配置和验证。
- 本地工具链与脚本无需兼容 Windows 原生环境，跨平台交付差异集中在 CI 构建矩阵内验证。
