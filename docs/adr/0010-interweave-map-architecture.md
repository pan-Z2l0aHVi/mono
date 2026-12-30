# ADR-0010: Interweave 关系图谱页（Map）自研 Canvas 与 Go 布局架构

- **Date**: 2026-11-30
- **Status**: 已取代（由 [ADR-0014](./0014-interweave-universe-architecture.md) 取代）

## 说明

本 ADR 记录 `/map` 页面早期「纯标签共现网络 + 模态抽屉堆叠 + 力导向内存布局 + 画布本地拖拽撤销栈」的设计方案，现已由星系图（Universe）视图架构整体取代。

新架构的领域模型、星系几何排布、交互策略与渲染管线请以 [ADR-0014](./0014-interweave-universe-architecture.md) 为准。
