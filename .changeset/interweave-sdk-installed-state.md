---
'@greypan/interweave-extension-sdk': minor
---

BREAKING: Add required `installed: boolean` field to `ExtensionState`, plus optional `summary` and `locales` (`ExtensionManifestLocale`) fields on `ExtensionManifest` with the `resolveExtensionManifestText(manifest, locale)` BCP-47 fallback helper.
