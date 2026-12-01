---
'@greypan/web-ui': major
---

Unify disabled auto-close behavior across `web-ui-select` and `web-ui-autocomplete`: disabling an open combobox via either the `disabled` property/attribute or an ancestor `<fieldset disabled>` (`formDisabledCallback`) now automatically closes the dropdown, dispatches `open-change` (`{ open: false }`), cancels pending open triggers, restores portal content, and releases scroll lock. Previously, `web-ui-select` kept its dropdown open and swallowed `Escape` when disabled while open; `web-ui-autocomplete` continues to keep its panel open and swallow `Escape` when `readonly` is toggled while open.
