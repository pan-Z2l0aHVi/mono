---
'@greypan/interweave': patch
---

Harden Interweave desktop updater security by enforcing fail-closed bundle and reparse-point checks on macOS and Windows and verifying detached Ed25519 signatures (`checksums.txt.sig`) for release checksums across all platforms.
