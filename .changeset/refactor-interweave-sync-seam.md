---
'@greypan/interweave': patch
---

Consolidate sync folder lifecycle orchestration, retry/mass-delete recovery, and missing-root auto-recovery polling into `SyncCoordinator`, shrinking `syncwatch.Manager` to a pure worker engine and eliminating the concurrency race where auto-recovery bypassed `lifecycleMu`.
