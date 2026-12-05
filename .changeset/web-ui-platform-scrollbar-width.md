---
'@greypan/web-ui': patch
---

Preserve native `scrollbar-width: auto` on Apple platforms (macOS, iOS, iPadOS) inside `.wui-scroll` containers while automatically syncing `--wui-scrollbar-width: thin` on `document.documentElement` for Windows and Linux desktops.
