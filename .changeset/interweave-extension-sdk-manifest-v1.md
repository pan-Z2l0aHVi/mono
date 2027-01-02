---
'@greypan/interweave-extension-sdk': minor
---

BREAKING: upgrade `ExtensionManifest` to Manifest v1 by removing top-level duplicate `name`/`summary`/`description` fields (use `locales` only), replacing `FrontendSlotConfig` (`arg1~3`) with strongly typed slots (`preview.fileExtensions`, `settings.section`), dropping `| null` from `backend`, and removing unused `arg1~3` fields from `ExtensionHost.context`.
