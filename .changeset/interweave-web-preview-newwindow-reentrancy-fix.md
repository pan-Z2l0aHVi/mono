---
"@greypan/interweave": patch
---

Fix macOS and Linux crash/race hazards when opening or closing child web preview windows (defer new-window creation off the native WebKit main-thread callback stack, dispatch child hook cleanup onto the UI thread, and avoid redundant animated `SetSize` / screen-coordinate mismatch).
