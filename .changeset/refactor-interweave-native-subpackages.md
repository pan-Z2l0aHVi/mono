---
'@greypan/interweave': patch
---

Restructure `backend/native` into capability subpackages (`clipboard`, `openwith`, `wallpaper`, `proxy`, `autostart`, `picker`, `shell`) while keeping the Wails `OSService` facade and its public API unchanged.
