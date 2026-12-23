---
'@greypan/interweave': minor
---

Refactor the built-in plain-text editor extension into a lazy-loaded Vue SFC powered by `@vueuse/core` `useRefHistory`, narrow its scope to plain-text formats (excluding Markdown and source code), remove the read/edit mode toggle and manual save button in favor of immediate debounced auto-save, and add Undo, Redo, and Revert-to-initial controls.
