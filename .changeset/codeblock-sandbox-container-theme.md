---
'@greypan/codeblock-sandbox': minor
---

Wrap the generated sandbox HTML container directly in `<web-ui-theme>`, sync `?theme=` before first paint, add `wrapBodyContent` option (defaulting to true when `injectBaseStyle` is enabled or a prebuilt `#codeblock-sandbox-theme` + `#codeblock-sandbox-root` shell is present, preserving `document.body` when `injectBaseStyle: false` is used standalone), adopt late `document.body` appends into `#codeblock-sandbox-root`, restore pre-existing `<web-ui-theme>` attributes on `dispose()`, and update README install blocks to segmented package-manager fences.
