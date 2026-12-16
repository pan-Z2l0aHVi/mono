---
'@greypan/interweave': patch
---

Improve accessibility semantics and design token consistency across the desktop UI:

- Remove nested `<main>` landmarks inside the library and gallery pages so only the root layout exposes a `<main>` landmark.
- Decouple gallery card click triggers from nested interactive media controls, upgrade the audio progress scrub bar to a keyboard-accessible `role="slider"` supporting arrow keys and `Home`/`End`, and bind dialog accessible labels on the settings dialog as DOM properties.
- Replace hardcoded grays, overlay surfaces, divider variables, and warning colors across navigation, library dialogs, drawers, rows, and map overlays with semantic `--wui-*` theme tokens.
