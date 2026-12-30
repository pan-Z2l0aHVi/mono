---
'@greypan/interweave': minor
---

Add builtin extension update checking and atomic in-place upgrades in Interweave: fetch `https://cdn.greypan.com/extensions/index.json` first with automatic GitHub Releases API fallback (including download/checksum fallback), preserve existing enabled/disabled state, silently check on opening the Extensions Center, show update buttons on builtin cards and the detail drawer only when an update is available, protect unsaved edits with a confirmation dialog, and hide all update entries for third-party extensions.
