---
'@greypan/web-ui': patch
'@greypan/interweave': patch
---

- Adjust `<web-ui-drawer>` `page-shift` from geometric decay (`16vw`/`16vh` base) to an uncapped logarithmic curve `10 * log2(1 + n)` (`10vw`/`10vh` for the first layer, steeper tail increments for stacked layers), updating `<web-ui-layout>` mobile drawer docs and tests accordingly.
- Use the `hugeicons:no-internet` icon in Interweave's `PreviewDrawer` empty state when a webpage blocks embedded iframe preview (`embed-blocked`).
