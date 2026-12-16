---
'@greypan/web-ui': major
---

Make `header-glow` on `<web-ui-layout>` transparent at rest (`opacity: 0`) by default and fade in smoothly as content scrolls underneath `<header>` (over the first `16px` of overlap), preventing top-row content washout while staying reactive to dynamic `slot="banner"` and header height changes.

Migration: if you rely on `header-glow` staying visible at rest at the top of the page, set `--wui-glow-opacity: 1` on `<web-ui-layout>` or an ancestor.
