---
'@greypan/codeblock-sandbox': patch
---

Wrap the generated sandbox HTML container directly in `<web-ui-theme>`, sync `?theme=` before first paint, import the full `@greypan/web-ui` barrel in the client runtime, adopt late `document.body` appends into `#codeblock-sandbox-root`, and update README install blocks to segmented package-manager fences.
