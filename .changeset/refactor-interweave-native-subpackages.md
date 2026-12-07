---
'@greypan/interweave': patch
---

Restructure `backend/native` into capability subpackages (`clipboard`, `openwith`, `wallpaper`, `systemproxy`, `autostart`, `scopedpicker`, `opener`) while keeping the Wails `OSService` facade and its public API unchanged.
