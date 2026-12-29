---
'@greypan/web-ui': minor
---

`toast` 的标题与正文不再截断：移除 3 行 clamp 与标题单行省略，改为 `overflow-wrap: anywhere` 自然换行、高度自适应，与 Sonner / Ant Design / MUI 等主流库一致。
