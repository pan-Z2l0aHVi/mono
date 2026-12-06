---
'@greypan/interweave': patch
---

Polish the `/gallery` page and media metadata pipeline: extract image/video dimensions and duration on ingest/sync and parallel background backfill, filter unready items without dimensions, switch header tabs to `web-ui-segmented` with `header-glow` and full-header window dragging, add a 3-tier persisted card-width selector and an advanced filter drawer entry, render borderless 18px rounded cards with a 3px inner focus highlight and 2:1 audio cards with multi-layer play ripples and draggable `.wui-glass` progress thumbs, unify single/batch card context menus, and reset selection state on route leave.
