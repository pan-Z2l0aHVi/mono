---
'@greypan/interweave': patch
---

Hide non-batch resource context menu items in multi-select mode, group batch tag actions under a `标签` submenu (`批量添加` / `批量移除`) with the `lucide:tag-cog` icon, and read macOS global `AppleLanguages` before POSIX env vars so `System Default` locale resolves accurately in dev and packaged builds.
