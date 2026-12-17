---
'@greypan/web-ui': minor
---

Polish visual details across Badge, ButtonGroup, Checkbox, Empty, ImagePreview, and ProgressCircle:

- **ImagePreview**: Switch the full-viewport backdrop to a theme-following translucent surface with frosted blur (`--wui-image-preview-backdrop-blur`, default `18px`), align the counter height with the close button, and add a subtle vertical divider before the zoom reset control in the toolbar.
- **Badge**: Replace the 1px border with a 2px `box-shadow` cutout ring and tuck default corner offsets inward for count and dot badges.
- **ButtonGroup**: Shorten the default divider length (`--wui-button-group-divider-length`) from `20px` to `14px`.
- **Checkbox**: Enlarge the default check icon canvas by `2px` (`--wui-selection-control-size + 2px`) while keeping the checkmark centered and stroke-drawing animation intact.
- **Empty**: Increase the default icon size (`--wui-empty-icon-size`) from `40px` to `48px`.
- **ProgressCircle**: Refine the `pie` variant to an outer thin ring with an inset filled sector and clear breathing gap.
