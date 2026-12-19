# Interweave 架构设计笔记

> 本地优先的跨格式资源编织器——不复制原文件，只维护轻量语义索引与星系图谱。

## 核心原则

1. **零侵入索引**：文件留在原有目录，网络链接保留原始 URL，只记录元信息与语义标签。
2. **多视图切换**：
   - **资源库 (`/library`)**：高密度虚拟滚动列表，支持实时检索、多选与批量标签编排。
   - **画廊 (`/gallery`)**：自适应瀑布流，聚焦图像与视频的视觉浏览。
   - **星系图 (`/map`)**：以标签为恒星、资源为行星、未分类资源为外环彗星，呈现知识引力拓扑。

## 示例片段

```ts
export interface SemanticOrbit {
  semiMajor: number
  semiMinor: number
  angularSpeed: number
}
```
