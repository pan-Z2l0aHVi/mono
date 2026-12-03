---
'@greypan/web-ui': patch
---

Align the button palette with the macOS reference. The light accent becomes `#0088fe`, and the tinted `danger` button now takes its label from the new `--wui-color-danger-tint` token with a `#f8c9c9` surface in light mode and `#673331` in dark mode. The tint can no longer be mixed out of `--wui-color-danger`, which stays reserved for the solid danger fill, and the danger label deliberately sits near 2.8:1 against its own surface to match Apple's destructive button. A `danger` button inside a button group loses that tinted surface, so its label is mixed toward `--wui-color-text` instead and stays at AA - which means a grouped danger button no longer renders in the same red as a standalone one.
