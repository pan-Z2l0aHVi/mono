---
'@greypan/web-ui': major
---

Polish component visual craft and defaults:

- Apply `.wui-glass` styling to unchecked `<web-ui-checkbox>` and `<web-ui-radio>` indicators while keeping checked states solid accent.
- Add `show-timestamp` / `showTimestamp` option on `<web-ui-toast>` and `toast()` (hidden by default) and reduce the close button size to `20px`.
- Add inline spacing between `<web-ui-spinner>` and its description text.
- Increase default `--wui-popover-padding` to `12px 16px`.
- Add deterministic soft pastel tints and refined typography to `<web-ui-avatar>` initials fallbacks with WCAG AA contrast across light and dark appearances.
- Introduce `--wui-input-number-width` (`160px`) for `<web-ui-input-number>` instead of sharing `--wui-input-width` (`200px`).

Migration: Replace `--wui-input-width` overrides targeting `<web-ui-input-number>` with `--wui-input-number-width`.
