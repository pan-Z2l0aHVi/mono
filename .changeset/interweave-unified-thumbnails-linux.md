---
"@greypan/interweave": minor
---

Implement Linux native thumbnail extraction (PR-C) using zero-cgo `purego` GStreamer static pipeline templates (with `g_object_set` URI injection and two-point black-frame skipping), `purego` GDK image still image decoding, and `pdftoppm` local and in-memory PDF page-0 rendering (removing external `ffmpeg` / `ffmpegthumbnailer` dependencies).
