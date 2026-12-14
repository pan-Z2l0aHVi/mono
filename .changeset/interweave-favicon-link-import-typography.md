---
'@greypan/interweave': patch
---

Improve web resource favicon fetching, link import interactions, replace dialog layout, and typography scale:

- Add public-host third-party favicon fallback (Google S2 and DuckDuckGo) with default placeholder filtering when direct page or `/favicon.ico` fetches are blocked (e.g. Cloudflare challenges), without leaking localhost or private hosts.
- Fix link import dialog input/submit handling, add unified 80ms input debouncing, allow `Enter` for newlines with `Cmd/Ctrl+Enter` to submit, and align the paste button with the secondary pill style.
- Redesign the replace resource dialog empty preview to fill remaining vertical space and unify the detail drawer's replace action icon.
- Enforce a 12px minimum font size, 14px body text, and larger heading hierarchy across Interweave views.
