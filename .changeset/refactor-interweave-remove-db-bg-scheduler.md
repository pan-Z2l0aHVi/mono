---
'@greypan/interweave': patch
---

Remove the ad-hoc `ScheduleBackground` goroutine from `storage.DB` so the storage layer stays focused on SQLite persistence, move coalesced single-file fingerprint hashing with explicit `Stop()` lifecycle into `core.FingerprintRecorder` (drained before `db.Close()`), and deduplicate `FingerprintRecorder.Backfill` to share `runBackfillTasks`.
