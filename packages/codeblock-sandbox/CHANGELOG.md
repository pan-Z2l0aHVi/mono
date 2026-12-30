# @greypan/codeblock-sandbox

## 2.1.3

### Patch Changes

- 9200526: Improve npm package metadata (`description`, `keywords`) and README badges and related-package links for better discoverability.
- 4419053: Add top-level `types` field matching the root export declaration in `package.json`.
- Updated dependencies [b2276d6]
- Updated dependencies [9200526]
- Updated dependencies [9200526]
- Updated dependencies [77c764e]
- Updated dependencies [8674ec5]
- Updated dependencies [89124a7]
- Updated dependencies [b70cf37]
- Updated dependencies [a07d4de]
- Updated dependencies [9cfffed]
- Updated dependencies [729bd4d]
- Updated dependencies [b9d2005]
- Updated dependencies [b3e55fa]
- Updated dependencies [780bed3]
- Updated dependencies [4c453b3]
- Updated dependencies [89124a7]
- Updated dependencies [4419053]
- Updated dependencies [1ebf19d]
- Updated dependencies [b736222]
- Updated dependencies [cea37db]
- Updated dependencies [ae1eb63]
- Updated dependencies [7510f77]
- Updated dependencies [08e8436]
- Updated dependencies [555ff6d]
- Updated dependencies [dbb5ae3]
- Updated dependencies [6a6d7ab]
- Updated dependencies [a12b702]
- Updated dependencies [e3c86fe]
- Updated dependencies [4d5ce8d]
- Updated dependencies [4419053]
- Updated dependencies [fe8800f]
  - @greypan/web-ui@19.0.0
  - @greypan/js-kit@6.0.0

## 2.1.2

### Patch Changes

- Updated dependencies [b70bd56]
- Updated dependencies [7d93f9b]
- Updated dependencies [b70bd56]
  - @greypan/js-kit@5.2.0
  - @greypan/web-ui@18.0.0

## 2.1.1

### Patch Changes

- Updated dependencies [dcd1f8e]
- Updated dependencies [a86bd3a]
- Updated dependencies [f87abec]
- Updated dependencies [b0142f4]
- Updated dependencies [3d1c70a]
- Updated dependencies [61217be]
- Updated dependencies [200661b]
- Updated dependencies [511d2a9]
- Updated dependencies [67445ec]
- Updated dependencies [f87abec]
- Updated dependencies [eeed6c6]
- Updated dependencies [af1ab02]
- Updated dependencies [e88dc91]
- Updated dependencies [c7fd174]
- Updated dependencies [b7db111]
- Updated dependencies [bcf0006]
- Updated dependencies [e32bf46]
  - @greypan/web-ui@17.0.0
  - @greypan/js-kit@5.1.1

## 2.1.0

### Minor Changes

- a670267: Export `./package.json` subpath, declare semver `peerDependencies` (`lit: ^3.0.0`, `vite: >=5.0.0`) instead of workspace catalog aliases, switch internal dependencies to caret ranges (`workspace:^`), narrow `sideEffects` to `["./dist/client.mjs"]`, include the MIT `LICENSE` file in published tarballs, and document `lit` installation in READMEs.

### Patch Changes

- Updated dependencies [a670267]
- Updated dependencies [d7a2a9d]
- Updated dependencies [42e2af0]
- Updated dependencies [42e2af0]
- Updated dependencies [aaa0ae8]
- Updated dependencies [a670267]
  - @greypan/js-kit@5.1.0
  - @greypan/web-ui@16.6.0

## 2.0.1

### Patch Changes

- e057c53: Use an internal `SandboxPluginLike<Ctx>` interface for heterogeneous make-only plugin arrays in host and client builders while keeping public plugin types and runtime behavior unchanged.
- 46a7ce7: Align `--wui-color-surface-secondary` fallback color with the updated `@greypan/web-ui` light-mode token (`#ebebf2`).
- Updated dependencies [e057c53]
- Updated dependencies [f19aa91]
- Updated dependencies [4ec6b6c]
- Updated dependencies [b12ea6b]
- Updated dependencies [d0554cf]
- Updated dependencies [46a7ce7]
- Updated dependencies [a5b073c]
- Updated dependencies [462baa5]
- Updated dependencies [52c3b69]
  - @greypan/js-kit@5.0.0
  - @greypan/web-ui@16.5.0

## 2.0.0

### Major Changes

- f113d53: Tighten the public `SandboxHostPlugin` and `SandboxClientPlugin` type contracts returned by sandbox plugin factories (`withHostConsoleBridge`, `withLoadTimeout`, `withAutoHeight`, `withClientConsoleBridge`).
  
  - Composing plugins with `.use()` now enforces capability compatibility, subtracts satisfied requirements, and models overridden members with last-wins types instead of intersections.
  - Calling `.make()` directly on a plugin with required context capabilities now requires passing the matching host or client context argument.

### Patch Changes

- b8dd477: Complete npm package metadata (`keywords`, `homepage`, `bugs`, `author`, and `repository.directory`) to improve discoverability on npm.
- Updated dependencies [b8dd477]
- Updated dependencies [f113d53]
- Updated dependencies [bfb12c0]
- Updated dependencies [b8dd477]
- Updated dependencies [fe7cc14]
- Updated dependencies [6b4f679]
  - @greypan/js-kit@4.0.0
  - @greypan/web-ui@16.4.1

## 1.1.0

### Minor Changes

- 0024151: Wrap the generated sandbox HTML container directly in `<web-ui-theme>`, sync `?theme=` before first paint, add `wrapBodyContent` option (defaulting to true when `injectBaseStyle` is enabled or a prebuilt `#codeblock-sandbox-theme` + `#codeblock-sandbox-root` shell is present, preserving `document.body` when `injectBaseStyle: false` is used standalone), adopt late `document.body` appends into `#codeblock-sandbox-root`, restore pre-existing `<web-ui-theme>` attributes on `dispose()`, and update README install blocks to segmented package-manager fences.
- 7c645f2: Mount `<web-ui-theme>` internally in the sandbox guest client, sync its `appearance` attribute with host theme changes, and derive base guest control styles from `--wui-*` design tokens. Adds `@greypan/web-ui` as a runtime dependency and requires `lit` as a peerDependency to back the `<web-ui-theme>` custom element.

### Patch Changes

- a77ff08: Replace nonexistent `--wui-color-surface-control-hover` with `--wui-color-surface-secondary` and remove redundant default `motion="system"` on `<web-ui-theme>`.
- Updated dependencies [d75605e]
- Updated dependencies [0a4a2d7]
- Updated dependencies [c271d9e]
- Updated dependencies [93399e7]
- Updated dependencies [f35fb38]
- Updated dependencies [b5140b5]
- Updated dependencies [2e7b4ab]
- Updated dependencies [6f9b1d2]
- Updated dependencies [ab70269]
- Updated dependencies [a77ff08]
  - @greypan/web-ui@16.4.0

## 1.0.0

### Major Changes

- Initial public release of `@greypan/codeblock-sandbox`:
  - Layered SDK architecture across `./core` (universal protocol, URL params, height clamping, safe console serialization), `.` (Host SDK), `./client` (Guest iframe SDK), and `./vite` (Vite plugin).
  - Headless Host SDK (`createSandboxHost` & `defineSandboxHost`) powered by `@greypan/js-kit` `definePlugin`, featuring unified `attach(frame)` lifecycle management, `withAutoHeight`, `withLoadTimeout`, and `withHostConsoleBridge`.
  - Guest runtime (`mountSandboxClient` & `defineSandboxClient`) with one-time URL parameter snapshotting, deferred post-load `ready` handshake, prototype-safe manifest lookup, `ResizeObserver` height tracking, error boundary, and `withClientConsoleBridge`.
  - Vite plugin (`codeblockSandbox` default export) supporting custom `entries`, zero-config `*.meta.js` scanning, `clientEntry` normalization, nested `sandboxHtmlFile` paths, and on-demand chunk splitting.
