---
'@greypan/interweave': patch
---

Fix Windows quit and install-and-restart hangs by bounding `nativeWorkerPool.Close(<=0)`, `MFShutdown`, and Windows TaskDialog dismissal waits, logging updater subcommand errors and slow shutdown stages to `interweave.log`, and normalizing Windows drive-letter `cache.db` SQLite URIs (`file:///C:/...`).
