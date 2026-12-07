---
'@greypan/web-ui': patch
---

Refresh generated Iconify icons (`andrsrxn-inbox`, `lucide-circle-question-mark`, `lucide-clipboard-paste`, `lucide-link`) from updated `@iconify-json/*` catalogs and replace the bare `offsetWidth` layout flush in `commit-layout.ts` with `getBoundingClientRect()` for `oxlint@1.96` compliance.
