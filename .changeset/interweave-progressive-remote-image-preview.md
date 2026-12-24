---
'@greypan/interweave': patch
---

Enable progressive rendering and persistent disk-backed caching for remote URL image previews in the preview drawer:

- Stream remote image previews through the Go asset handler with a bounded disk LRU cache (`512 MiB` high-water / `435 MiB` low-water / `50 MiB` single-file cap), permanent cache reuse across sessions, automatic invalidation on source URL replacement or deletion, and explicit `?refresh=1` manual reload via the preview drawer menu.
- Remove the opaque loading scrim and keep the cached thumbnail visible underneath while the full image streams in progressively, unmounting the thumbnail on load and shrinking the centered loading spinner.
- Decouple remote URL image preview state from `resource.updatedAt` mutations so unrelated metadata edits no longer tear down loaded images.
