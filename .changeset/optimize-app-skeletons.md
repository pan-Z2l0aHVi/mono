---
'@greypan/interweave': patch
---

Align the resource list long-press click guard threshold with `CONTEXT_MENU_LONG_PRESS_MS` (`500ms`) and bind `long-press-delay` on `<web-ui-context-menu>` to the same constant, fixing slow taps (`260–499ms`) being swallowed without opening the context menu or selecting the row.
