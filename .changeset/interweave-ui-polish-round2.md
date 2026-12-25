---
'@greypan/icons': minor
'@greypan/interweave': patch
---

Add `icon-park-outline:game-ps`, `icon-park-outline:puzzle`, and `lucide:package-open` icon exports to `@greypan/icons` (with `@iconify-json/uil` added to the catalog).

Polish Interweave UI across extensions center, library/gallery filter panels, detail drawer, preview drawer, and dialogs:

- Extensions center: right-aligned header action with accent `lucide:package-open` icon, `.wui-glass` cards, installed/available sections with Apple-style SVG icons and iOS corner radii, bottom-right status dot + switch, context menu (`update`, `export`, `uninstall` with confirm dialog) and disabled native context menu, equal-height placeholder card, and `web-ui-progress-circle` mock install progress.
- Filter panel & toolbar: move advanced filter before sort controls, move reset button and ordinary filter chips into the collapsible filter bar, drop redundant source/kind/availability prefixes, disable chips in selection mode, and inherit the advanced filter badge on the collapsed filter toggle.
- Detail drawer, preview drawer & dialogs: 3-column equal-width quick actions, tag card edit button moved to header, left-aligned reset button in advanced filter drawer, refined audio focus ring, monospace code blocks and relaxed line-height in markdown preview, unified dialog padding (`20px`), cleaner placeholders, plain right-aligned importing/restoring labels, and synced `wuchale` locale catalogs.
