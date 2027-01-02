---
'@greypan/web-ui': patch
---

Switch `pointer-focus` `onKeyDown` keyboard-modality detection from a key whitelist to an exclusion list (ignoring pure modifier/lock keys, `Escape`, `Ctrl`/`Meta`/`Alt` shortcuts, and media keys while preserving `Shift+F10` and normal character/edit/function keys).
