---
'@greypan/web-ui': minor
---

Improve accessibility and forced-colors support across `web-ui-checkbox-group`, `web-ui-image-preview`, `web-ui-layout`, `web-ui-switch`, and `web-ui-slider`:

- Sync `role="group"` and `aria-disabled` on `<web-ui-checkbox-group>` (including form-associated disabled state) and add reflected `aria-label` and `aria-labelledby` attributes.
- Add `imagePreview` to `ImagePreviewAriaLabels` for the modal dialog accessible name and trap Tab focus within the open `imagePreview()` dialog.
- Add `@media (forced-colors: active)` keyboard focus indicators using system `Highlight` outlines for `<web-ui-layout>` sidebar resize handles, `<web-ui-switch>`, and `<web-ui-slider>`.
