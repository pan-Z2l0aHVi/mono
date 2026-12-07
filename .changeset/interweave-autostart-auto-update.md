---
'@greypan/interweave': patch
---

Add a "Launch at Startup" switch under the General settings tab (registering macOS LaunchAgent and Windows HKEY_CURRENT_USER Run entries, and starting directly in Light Mode when "Minimize to Tray on Close" is enabled), and introduce a Network group in General settings with a "Check for Updates Automatically" switch that silently checks for updates on launch and opens the native update dialog when a newer version is available.
