---
'@greypan/interweave': minor
---

Consolidate media format knowledge into a pure-Go `internal/formatprobe` package, rename `library/media` to `library/assets`, and make the backend authoritative for media metadata: audio durations for M4A/FLAC/WAV/MP3 Xing, video duration and track-aware metadata, embedded artwork for audio/video and whitelisted ZIP documents, remote audio metadata and artwork via ranged reads, and fill-only frontend metadata reporting that never overwrites backend values.
