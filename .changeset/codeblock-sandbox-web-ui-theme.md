---
'@greypan/codeblock-sandbox': minor
---

Mount `<web-ui-theme>` internally in the sandbox guest client, sync its `appearance` attribute with host theme changes, and derive base guest control styles from `--wui-*` design tokens. Adds `@greypan/web-ui` as a runtime dependency and requires `lit` as a peerDependency to back the `<web-ui-theme>` custom element.
