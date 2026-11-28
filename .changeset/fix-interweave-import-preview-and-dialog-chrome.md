---
'@greypan/interweave': patch
---

Fix import-dialog thumbnails disappearing in large batches and tighten the two-column workspace dialog chrome:

- Raise the pending preview LRU capacity from 64 to 1024 so a full batch (historical batches reached 145 items) no longer evicts earlier preview tokens; evicted rows previously fell back to a generic icon permanently because preview preparation runs once at enqueue time.
- Tighten the add and restore dialog chrome (`--wui-dialog-title-gap` 16→8, card top padding 20→14) so the pending-import and found column titles sit closer to the dialog top, and sync the content-height chrome constant (142→128) so the freed space becomes visible list height.
- Tighten the first queue row's top padding to the 6px focus-ring headroom in both dialogs, and unify row action buttons at 24px so a single-line title + address text block (24 + 16 = 40px) matches the 40px thumbnail height exactly — the text block's top and bottom edges align with the thumbnail edges.
