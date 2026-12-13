---
'@greypan/codeblock-sandbox': major
---

Tighten the public `SandboxHostPlugin` and `SandboxClientPlugin` type contracts returned by sandbox plugin factories (`withHostConsoleBridge`, `withLoadTimeout`, `withAutoHeight`, `withClientConsoleBridge`).

- Composing plugins with `.use()` now enforces capability compatibility, subtracts satisfied requirements, and models overridden members with last-wins types instead of intersections.
- Calling `.make()` directly on a plugin with required context capabilities now requires passing the matching host or client context argument.
