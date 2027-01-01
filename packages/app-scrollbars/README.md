# @greypan/app-scrollbars

> Shared overlay scrollbar options for the workspace apps.

English | [简体中文](./README.CN.md)

## What it provides

`@greypan/web-ui` does not depend on it. Web UI components use native CSS scrollbars with the `--wui-scrollbar-handle` token.

`overlayscrollbars` comes from the workspace catalog, so the bundled CSS and the runtime used by each app stay on the same version.

On phones and tablets, where the primary pointer is coarse, the default options enable `showNativeOverlaidScrollbars`. OverlayScrollbars then leaves the platform's native overlaid scrollbars visible instead of drawing its own. This only applies when both axes use overlaid native scrollbars; touchscreen laptops whose primary pointer is fine keep the custom scrollbars.

## Usage

```ts
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react' // or overlayscrollbars-vue
```

Importing the package also loads its stylesheet. Pass the default export wherever OverlayScrollbars is initialized.

```tsx
<OverlayScrollbarsComponent options={appScrollbarsOptions}>{children}</OverlayScrollbarsComponent>
```

To take over the document scrollbar, initialize `document.body` **before mounting the framework root** (for example, before `createRoot(...).render(...)` or `createApp(...).mount(...)`). The package also registers the click-scroll plugin, so clicking the track scrolls to the clicked position.

```ts
import appScrollbarsOptions, { OverlayScrollbars } from '@greypan/app-scrollbars'

OverlayScrollbars(document.body, appScrollbarsOptions)
```

Avoid deferring `document.body` initialization to a root component's `useEffect` or `onMounted`. Initializing OverlayScrollbars on `document.body` moves existing `<body>` children (such as `#root` or `#app`) into its viewport wrapper. If the mounted subtree already contains an `<iframe>`, moving it in the DOM aborts its in-flight load (`net::ERR_ABORTED`) and reloads it, and causes custom elements in the subtree to run an extra `disconnectedCallback` -> `connectedCallback` cycle. Calling `OverlayScrollbars(document.body, appScrollbarsOptions)` before mounting avoids this race and is idempotent under HMR because OverlayScrollbars caches instances per target element.

## Tokens

| Token                           | Owner             | Meaning                                                                    |
| ------------------------------- | ----------------- | -------------------------------------------------------------------------- |
| `--wui-scrollbar-handle`        | `@greypan/web-ui` | Resting thumb colour. The outermost theme mirrors it to `documentElement`. |
| `--app-scrollbar-handle-hover`  | this package      | Thumb colour while hovered.                                                |
| `--app-scrollbar-handle-active` | this package      | Thumb colour while pressed.                                                |

Native scrollbars have no hover or active states, so `web-ui` defines only the resting token. The theme switches all three through `web-ui-theme[resolved-appearance]`. The document scrollbar under `<body>` follows through `html:has()`.

## API

### Default export

`PartialOptions` for OverlayScrollbars. It applies the bundled scrollbar style, hides the scrollbar after 2 seconds without scrolling, scrolls to the clicked position without animation, and shows native overlaid scrollbars on coarse-pointer devices.

### `APP_SCROLLBARS_THEME`

The style class name, `os-theme-macos`. It is the `scrollbars.theme` value in the default export and is also defined in the bundled stylesheet.

### `shouldUseNativeScrollbars`

Returns whether the primary pointer matches `(pointer: coarse)`. Environments without `matchMedia` return `false`. The default export calls this once at module evaluation time.

## SSR

This package intentionally keeps a single entry that imports `./style.css` so the bundled stylesheet stays paired with the options object.

- **SSR bundlers (Vite / Next.js / Nuxt)**: Supported when the bundler processes CSS for this package (for example, adding `@greypan/app-scrollbars` to `ssr.noExternal` in Vite or `transpilePackages` in Next.js). `shouldUseNativeScrollbars()` safely falls back to `false` when `window` or `matchMedia` is unavailable.
- **Plain Node.js ESM (`import '@greypan/app-scrollbars'` without a CSS loader)**: Not supported, because Node.js cannot natively import `.css` modules. Keep imports inside bundler-processed code or dynamically import on the client.
