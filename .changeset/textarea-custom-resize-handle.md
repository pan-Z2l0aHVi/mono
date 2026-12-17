---
'@greypan/web-ui': minor
---

Replace the native `<textarea>` resize grip in `web-ui-textarea` with a custom bottom-right `pajamas:resize` handle driven by Pointer Events, anchored to the container corner regardless of `suffix`/`clearable`, rendered in a lighter color across states, and usable in `disabled` and `readonly` modes. Add the `no-resizable` boolean property to hide the handle and disable manual vertical resizing, and scope `max-height` to `autosize` mode while clamping manual shrinking to the current `rows` natural height.
