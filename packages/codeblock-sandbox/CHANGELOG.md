# @greypan/codeblock-sandbox

## 1.0.0

### Major Changes

- Initial public release of `@greypan/codeblock-sandbox`:
  - Layered SDK architecture across `./core` (universal protocol, URL params, height clamping, safe console serialization), `.` (Host SDK), `./client` (Guest iframe SDK), and `./vite` (Vite plugin).
  - Headless Host SDK (`createSandboxHost` & `defineSandboxHost`) powered by `@greypan/js-kit` `definePlugin`, featuring unified `attach(frame)` lifecycle management, `withAutoHeight`, `withLoadTimeout`, and `withHostConsoleBridge`.
  - Guest runtime (`mountSandboxClient` & `defineSandboxClient`) with one-time URL parameter snapshotting, deferred post-load `ready` handshake, prototype-safe manifest lookup, `ResizeObserver` height tracking, error boundary, and `withClientConsoleBridge`.
  - Vite plugin (`codeblockSandbox` default export) supporting custom `entries`, zero-config `*.meta.js` scanning, `clientEntry` normalization, nested `sandboxHtmlFile` paths, and on-demand chunk splitting.
