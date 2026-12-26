---
'@greypan/js-kit': major
---

Rename the single-item queue API for clarity: `defineQueue` becomes `defineConsumeQueue`, `QueueOptions` / `QueueController` / `QueueConsumeResult` become `SingleQueueOptions` / `SingleQueueController` / `SingleQueueConsumeResult`, and the legacy `defineBatchEmitter` API (including `BatchEmitterOptions` and `BatchEmitterController`) is removed. `BatchSchedule` now uses `kind` instead of `mode` (`{ kind: 'microtask' }`, `{ kind: 'delay', ms }`).
