---
'@greypan/interweave': patch
---

Skip Windows cloud-only placeholder files (`FILE_ATTRIBUTE_OFFLINE`, `FILE_ATTRIBUTE_RECALL_ON_OPEN`, `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`) during background media metadata probing and fingerprint hashing so Interweave does not trigger unsolicited iCloud/OneDrive auto-downloads, and bound `HashBackfillRunner.Stop()` / `FingerprintRecorder.Stop()` waits to prevent stalled OS file I/O from freezing app quit or update restart.
