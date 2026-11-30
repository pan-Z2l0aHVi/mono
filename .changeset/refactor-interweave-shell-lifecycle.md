---
'@greypan/interweave': patch
---

Consolidate Interweave desktop window lifecycle, light mode, system tray synchronization, macOS Dock visibility, and anti-orphan recovery into a single pure-Go state machine in `internal/shell`, eliminating cross-file state drift and adding race-tested lifecycle coverage.
