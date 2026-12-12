---
'@greypan/web-ui': minor
---

Expose public CSS custom properties `--wui-glass-shadow`, `--wui-glow-inset`, `--wui-glow-direction`, and `--wui-textarea-padding`, replacing internal `--wui-internal-*` references for `.wui-glass` and `.wui-glow`, and ensure default `<web-ui-button>` without an explicit `variant` attribute receives the default `glass` button color and hover/active tokens.
