---
'@greypan/interweave': minor
---

Extract `builtin.document-editor` into standalone workspace package `@greypan/interweave-ext-text-editor`, expose host shared runtime modules (`vue`, `@greypan/web-ui`, `@greypan/web-ui/icons`, `@greypan/interweave-extension-sdk`) via `<script type="importmap">`, and harden `ExtensionSlot` with `flush()` timeout handling and session-scoped `host.ui.reportError()`.
