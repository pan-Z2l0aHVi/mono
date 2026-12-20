---
'@greypan/web-ui': patch
---

Fix modal dialog and drawer portal detection for nested shadow overlays such as token `+N` popovers, remove non-link `cursor: pointer` on token controls while preserving `not-allowed` in disabled states, prevent token label descender clipping, and collapse older selected tokens into a left-side `+N` badge so newly selected tokens remain visible adjacent to the input.
