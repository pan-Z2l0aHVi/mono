---
'@greypan/browser-kit': patch
---

Harden file and tracker helpers for DOM-less Node.js / SSR environments:

- Guard `downloadFile` and `beaconTransport` to return cleanly without throwing when `window` or `document` is unavailable.
- Reject `getImageInfo` with a descriptive error when `Image` is unavailable.
- Switch `isValidBase64` from `window.atob` to `globalThis.atob`.
- Add `Blob#arrayBuffer()` fallbacks for `fileToBase64` and `isSameFileType` (`getFileHeader`) when `FileReader` is unavailable.
