---
'@greypan/interweave': patch
---

Standardize frontend Rolldown vendor code splitting into `vue-vendor` and `vue-third-party-vendor` using default recursive dependency grouping, and move the WKWebView `ScrollTimeline` guard into a synchronous `<head>` script in `index.html` so it always runs before static vendor chunks evaluate.
