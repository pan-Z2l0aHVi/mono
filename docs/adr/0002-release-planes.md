# ADR-0002: 发布平面

- **Date**: 2026-08-02
- **Status**: 已接受

## 背景

Changesets 生成共享的 Version PR，但 npm registry 发布与桌面端交付所需的权限、工作流和工具链不同，不能由同一条流水线串行承担。

## 决策

- registry 发布、桌面端交付与后端 Go 服务容器镜像是相互独立的发布平面，各自拥有独立的工作流、权限、工具链和重试路径，并行执行：
  - **npm registry 发布**：公开包通过 Trusted Publishing 发布。
  - **桌面端交付**：Wails 安装程序通过 GitHub Release 发布。
  - **后端 Go 服务容器镜像**（2026-12-10 演进补充，详见 [ADR-0019](./0019-backend-services-deployment.md)）：`apps/*-server/package.json` 版本号变更随 `changeset-release/main` Version PR 合并后触发 [`.github/workflows/backend-images.yml`](../../.github/workflows/backend-images.yml)，构建并推送多架构（`linux/amd64`、`linux/arm64`）纯 SemVer OCI 镜像至 GHCR（仅打 `X.Y.Z` 与最高稳定版 `latest`），并幂等创建 `<service>/vX.Y.Z` annotated Git tag 与 GitHub Release。
- Version PR 的合并是唯一的正式发布授权；手动运行仅可用于验证产物，不构成正式发布。

## 后果

- 三个平面并行执行，可独立重试，互不阻塞；实际发布结果以各 workflow 和发布产物为准。
