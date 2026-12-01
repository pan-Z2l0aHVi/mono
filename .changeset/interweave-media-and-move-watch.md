---
'@greypan/interweave': minor
---

- Prioritize embedded audio metadata cover art (MP3/ID3v2, FLAC, MP4/M4A, OGG/Opus) for music thumbnails in the resource list, detail drawer, and pending import queue, falling back to system thumbnails and default icons.
- Extract real default application and File Explorer icons on Windows for the "Open With" menu.
- Fix thumbnails stalling in a loading state on Windows for large libraries and remove default pending thumbnail count limits.
- Disable download controls on both `<audio>` and `<video>` elements in the preview drawer.
- Detect runtime moves of manually added resource files and prompt users with a confirmation dialog (single or batched with checkboxes) to update file paths without renaming titles or stealing window focus, and unify batch delayed-merge confirmation for duplicate imports.
- Add `Cmd/Ctrl + C` shortcut support for copying the focused resource in the resource list with a platform shortcut hint in the context menu.
- Standardize delete icons across the app to `octicon:trash-16` at the default icon size.
