---
'@greypan/interweave': patch
'@greypan/web-ui': patch
---

Polish the `/gallery` page and media metadata pipeline: extract image/video dimensions and duration on ingest/sync and in parallel background backfill, filter out unready/invalid media items without dimensions, switch header tabs to `web-ui-segmented` with `header-glow`, add a 3-tier persisted card-width selector, render borderless 18px rounded full-bleed cards with delayed skeleton loading and multi-line bottom titles, and support interactive debounced video hover scrubbing.
