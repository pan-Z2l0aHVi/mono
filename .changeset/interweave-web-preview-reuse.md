---
'@greypan/interweave': patch
---

Hide and reuse the native web preview window instead of destroying it immediately on close, clearing active pages to `about:blank` and destroying the hidden window after 15 minutes of idle time.
