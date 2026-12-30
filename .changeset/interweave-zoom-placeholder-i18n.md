---
'@greypan/interweave': patch
---

Defer `PLACEHOLDER_SNAPSHOT` and `PreviewSettingsRuntime` accent/zoom preset label evaluation via getters so wuchale translations resolve against the active locale instead of freezing `[i18n-404:*]` at module import time.
