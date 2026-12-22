---
'@greypan/web-ui': patch
---

修复 `web-ui-popover`（补齐面板可访问名称及 `aria-label` / `aria-labelledby` 透传、移除跨 Shadow DOM 悬空 `aria-controls`）、`web-ui-avatar`（内层 `<img>` 统一 `alt=""` 避免 `image-alt` 违规与重复读屏）与 `web-ui-middle-ellipsis`（隐藏测量节点补充 `aria-hidden="true"`）的无障碍缺陷，并将全量 `axe-core` 浏览器冒烟扩展至覆盖所有 DOM 组件。
