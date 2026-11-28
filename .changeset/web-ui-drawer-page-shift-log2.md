---
'@greypan/web-ui': patch
---

Adjust `<web-ui-drawer>` `page-shift` from geometric decay (`16vw`/`16vh` base) to an uncapped logarithmic curve `10 * log2(1 + n)` (`10vw`/`10vh` for the first layer, steeper tail increments for stacked layers), updating `<web-ui-layout>` mobile drawer docs and tests accordingly.
