---
'@greypan/web-ui': minor
---

Keep image preview placeholders and full images in the same render box when `width` and `height` are omitted. Entries with a `placeholder` but no intrinsic dimensions now fit both the placeholder and the full image to the stage with `contain`, so the preview no longer jumps in size when the full image finishes loading; pan bounds, backdrop close, and double-click zoom continue to follow the visible image content instead of the letterbox area.
