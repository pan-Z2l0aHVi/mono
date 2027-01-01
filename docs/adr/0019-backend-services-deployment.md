# ADR-0019: 后端 Go 服务容器化发布与部署架构

- **Date**: 2026-12-09（2026-12-10 演进为 Changesets 纯 SemVer 发版与一键部署）
- **Status**: 已接受
- **关联文档**: [ADR-0002](./0002-release-planes.md)、[ADR-0013](./0013-backend-services-architecture.md)

## 背景

仓库内 Go 后端服务需要统一的容器化产物形态、自动化语义版本发布链路与可回退的 VPS 部署编排，同时兼容「托管于仓库部署栈的服务」与「仅发布镜像、由外部栈编排的服务」两类运行场景。

## 决策

- **产物与镜像构建**：后端交付唯一产物为多架构（`linux/amd64` + `linux/arm64`）OCI 容器镜像，推送至全小写路径的 Public GHCR 仓库，并同步创建 `<service>/vX.Y.Z` annotated tag 与 GitHub Release。采用原生交叉编译与 distroless nonroot 精简运行时，基础镜像固定多架构 digest，启用 provenance 与 SBOM，不写共享 GHA 构建缓存。
- **Changesets 纯 SemVer 发布平面**：后端服务以私有包身份纳入仓库 Changesets 版本管理（`allowedPrivateVersioned` 显式放行，不被 npm 流水线发布）。发布流水线仅响应 `changeset-release/main` 合并，按版本号变化的服务触发纯 SemVer 镜像推送；推送前校验远端清单与 `revision` annotation 实现不可变保护与幂等重跑恢复。
- **校验门禁分层（Image vs Deploy）**：验证流水线区分镜像服务（`IMAGE_SERVICES`）与在线部署服务（`DEPLOY_SERVICES`）。所有含 `Dockerfile` 的后端服务均须登记镜像构建与发布白名单；仅纳入仓库 VPS 编排栈的服务额外校验部署工作流、远端脚本与 Compose 配置一致性（详见 `backend-verify.yml` 与 `backend-images.yml`）。
- **两阶段部署与运行时隔离**：在线部署采用 `workflow_dispatch` 手动触发（绑定 `main` 分支受保护环境），支持单服务按 tag 指定部署/回退与紧急跳过配置同步。远端脚本按「预同步快照 → 配置同步 → 拉镜与原子更新并逐服务启动 → 容器健康探活 → 失败自动回滚」两阶段执行。Compose 栈实施边缘网、内部数据库网与内部 gRPC 网逻辑隔离，容器只读文件系统并丢弃全部 capabilities；Caddy 已退役，服务仅绑定宿主机回环地址，统一由宿主机现有 Nginx 反代对外暴露并屏蔽 `/health/ready` 与执行限流。
- **演进与非目标**：部署流程不执行自动 down-migration，schema 与 Compose 变更须遵守 expand-contract 向后兼容原则；不引入 Kubernetes、Swarm、Vault 或内置 Nginx 容器。

## 后果

- 公开镜像与不可变 tag 保护简化了 VPS 免密拉取与版本回退；`IMAGE_SERVICES` / `DEPLOY_SERVICES` 拆分支持扩展外部栈托管的服务。
- 生产部署经 [`backend-deploy.yml`](../../.github/workflows/backend-deploy.yml) 手动触发：runner 侧 [`deploy/scripts/deploy-runner.sh`](../../deploy/scripts/deploy-runner.sh) 把 [`deploy/scripts/deploy-remote.sh`](../../deploy/scripts/deploy-remote.sh) 经 SSH stdin 送到 VPS 执行 `preflight → pre-sync → rsync → apply`，写入前做目录身份守卫，失败按 tag/`compose.yaml` 快照回滚；服务器由 [`deploy/scripts/bootstrap-host.sh`](../../deploy/scripts/bootstrap-host.sh) 幂等引导，首次启用前须先完成 GitHub `production` 环境限 `main`、录入 `VPS_*` secrets 与宿主机 Nginx vhost（见 [`deploy/README.md`](../../deploy/README.md)）。`deploy/compose.yaml` 中 `analytics-server` 仍为内存接收模式。
- 新增后端服务时只需按实际部署归属接入 Changesets、构建模板与对应白名单，具体步骤与参数以工作流及 `deploy/README.md` 为准。
