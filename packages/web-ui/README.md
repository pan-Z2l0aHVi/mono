# @greypan/web-ui

<img src="https://cdn.greypan.com/markdown/bo-transparent.png" alt="web-ui-logo" width="160" />

[![npm version](https://img.shields.io/npm/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/web-ui)](https://bundlephobia.com/package/@greypan/web-ui)
[![node version](https://img.shields.io/node/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)

English | [简体中文](./README.CN.md)

## Live demos

[![overview](https://cdn.greypan.com/components-family-en.webp)](https://greypan.com/mono/react-web-ui-demo)

- [React demo](https://greypan.com/mono/react-web-ui-demo)
- [Vue demo](https://greypan.com/mono/vue-web-ui-demo)

## Quick install

```npm
npm install @greypan/web-ui
```

```pnpm
pnpm add @greypan/web-ui
```

```bun
bun add @greypan/web-ui
```

```yarn
yarn add @greypan/web-ui
```

`lit` (Lit 3, see `peerDependencies` in `package.json`) is a required peer dependency. Install it too if your project does not already have it. `@greypan/web-ui` builds on Lit 3 and ES2021, so your target browsers must support Custom Elements v1 and Shadow DOM v1 (`Chrome >= 111`, `Edge >= 111`, `Safari / iOS >= 16.4`, `Firefox >= 128`).

We recommend upgrading to the latest React or Vue version for the best Web Component support. React 19 and Vue 3.5 or later bind custom element properties and events directly and include full TypeScript support in this package. React 16.8 to 18 and Vue 3.0 to 3.4 also work through wrappers, `ref` bindings, or `.prop` modifiers.

## Usage

Components are native custom elements. Import their modules to register them before using their tags. To register all components, import the package in your application entry point:

```ts
import '@greypan/web-ui'
```

Alternatively, import individual components. Each tag you use needs its corresponding import:

```ts
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/input'
```

When using on-demand imports, also import imperative APIs (such as `toast`, `imagePreview`, and `shake`) from their `@greypan/web-ui/components/*` subpaths. Value imports from the root `@greypan/web-ui` entry pull in all component registrations via side effects, while `import type` does not. For Vite 8+ (Rolldown) projects, `@greypan/web-ui/vite` exports `webUiCodeSplittingGroups()` to group shared runtime chunks.

### Framework version support

How a custom element receives properties and emits events depends on the host framework version, not a restriction of this package.

| Framework version  | Properties and custom events                                  | Package type reference                | Recommended setup                                          |
| ------------------ | ------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| React 19 and later | Native property assignment and `on<event>` listeners          | Supported with `@types/react >= 19`   | Direct JSX usage                                           |
| React 16.8 to 18   | JSX sets attributes only and skips custom events              | Use local JSX types or wrapper        | `useRef` + `useEffect`, or `@lit/react` for React 17 to 18 |
| Vue 3.5 and later  | Native `in` property check, `.prop`, and `@event`             | Supported with `vue >= 3.5`           | Direct template usage with `isCustomElement`               |
| Vue 3.0 to 3.4     | Native `in` property check and `@event`; `.prop` added in 3.2 | Use element classes or `.vue` wrapper | `isCustomElement`, plus `.prop` in 3.2 to 3.4              |

### React

#### React 19 and later

React 19.0.0 added native custom element support. On the client, React assigns props that match a property on the element instance as DOM properties, and sets all other props as attributes. Custom events bind via case-sensitive, dash-preserving `on<event>` props. Use `class` and `for` instead of `className` and `htmlFor` on custom elements.

This example uses React 19 and TypeScript.

1. Import the components you need in your application entry point, such as `@greypan/web-ui/components/button` and `@greypan/web-ui/components/input`.
2. Add the type reference to your project's `src/vite-env.d.ts` or `env.d.ts`, and ensure that file is included in your TypeScript configuration:

```ts
/// <reference types="@greypan/web-ui/types/react" />
```

3. Use the components in JSX:

```tsx
import { useState } from 'react'

export function App() {
  const [name, setName] = useState('')

  return (
    <>
      <web-ui-input value={name} placeholder="Name" onInput={event => setName(event.currentTarget.value)} />
      <web-ui-button variant="primary" onClick={() => alert(name)}>
        Greet
      </web-ui-button>
    </>
  )
}
```

Use camelCase property names for booleans, numbers, arrays, and objects, such as `noScrollLock={true}`. Pass booleans as `true` or `false` instead of writing `disabled="false"`: an HTML boolean attribute is enabled whenever it is present.

Use React names for native events, such as `onClick` and `onInput`. For custom events, retain the original name and hyphens:

```tsx
<web-ui-dialog open={open} onopen-change={event => setOpen(event.detail.open)} />
```

The type reference generates JSX props for hyphenated custom events such as `onopen-change`. For non-hyphenated custom events such as `closed`, attach a listener through `ref` and `addEventListener`. Place named slots on child elements, for example `<div slot="header">`. To access an element instance, use `useRef<WebUiDialog>(null)`; import types such as `WebUiDialog` from `@greypan/web-ui`.

#### Earlier versions: React 16.8 to 18

React 16.8 to 18 pass JSX props as HTML attributes via `setAttribute` and do not bind custom events such as `open-change` in JSX. Assign non-string properties and attach custom event listeners through `useRef` and `useEffect`, or use `@lit/react` (`createComponent`) in React 17 and 18:

```tsx
import '@greypan/web-ui/components/dialog'

import type { WebUiDialog } from '@greypan/web-ui'
import { type DetailedHTMLProps, type HTMLAttributes, type ReactNode, useEffect, useRef } from 'react'

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'web-ui-dialog': DetailedHTMLProps<HTMLAttributes<WebUiDialog>, WebUiDialog>
    }
  }
}

interface DialogProps {
  open: boolean
  noScrollLock?: boolean
  onOpenChange?: (open: boolean) => void
  children?: ReactNode
}

export function Dialog({ open, noScrollLock = false, onOpenChange, children }: DialogProps) {
  const ref = useRef<WebUiDialog | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.open = open
    el.noScrollLock = noScrollLock
  }, [open, noScrollLock])

  useEffect(() => {
    const el = ref.current
    if (!el || !onOpenChange) return
    const handler = (event: Event) => onOpenChange((event as CustomEvent<{ open: boolean }>).detail.open)
    el.addEventListener('open-change', handler)
    return () => el.removeEventListener('open-change', handler)
  }, [onOpenChange])

  return <web-ui-dialog ref={ref}>{children}</web-ui-dialog>
}
```

`@greypan/web-ui/types/react` requires `@types/react >= 19`. In `@types/react` 18 and earlier, declare the raw custom element tags you wrap in global `JSX.IntrinsicElements` as shown above. React 16.7 and earlier lack Hooks and are not recommended.

#### Optional: automatic component imports

With Vite, you can install `@greypan/unplugin-web-components` to import components based on the tags you use. Keep the `/// <reference types="@greypan/web-ui/types/react" />` declaration in React 19 (or your global `JSX.IntrinsicElements` declarations in React 16.8 to 18). Place `unpluginWebComponents` before `react()` in `vite.config.ts` so it runs before React transforms JSX tags away, and include `webUiOptimizeDeps` when using dynamic or file-based routes:

```npm
npm install -D @greypan/unplugin-web-components
```

```pnpm
pnpm add -D @greypan/unplugin-web-components
```

```bun
bun add -D @greypan/unplugin-web-components
```

```yarn
yarn add -D @greypan/unplugin-web-components
```

```ts
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...webUiOptimizeDeps] },
  plugins: [unpluginWebComponents({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', sideEffects: true }), react()]
})
```

> Using `@greypan/icons` with Vite? See [Additional exports](#additional-exports) for `iconsDevPlugin()` and `withoutIconOptimizeDeps()`.

### Vue

#### Vue 3.5 and later

This example uses Vue 3.5, Vite, and TypeScript.

1. Import the components you need in your application entry point, such as `@greypan/web-ui/components/button` and `@greypan/web-ui/components/input`.
2. Configure the Vue compiler in `vite.config.ts` to recognize `web-ui-*` as custom elements:

```ts
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue({ template: { compilerOptions: { isCustomElement: tag => tag.startsWith('web-ui-') } } })]
})
```

3. Add the type reference to your project's `src/vite-env.d.ts` or `env.d.ts`, and ensure that file is included in your TypeScript configuration:

```ts
/// <reference types="@greypan/web-ui/types/vue" />
```

4. Use the components in your template:

```vue
<script setup lang="ts">
import { ref } from 'vue'

const name = ref('')
function greet() {
  alert(name.value)
}
</script>

<template>
  <web-ui-input :value="name" placeholder="Name" @input="name = $event.target.value" />
  <web-ui-button variant="primary" @click="greet">Greet</web-ui-button>
</template>
```

Use camelCase property names when dynamically binding booleans and non-string values, such as `:sidebarCollapsed="false"`. You can also use Vue's `.prop` modifier or `.` shorthand added in Vue 3.2, such as `.open="open"`. Use the original name for custom events, for example `@open-change="open = $event.detail.open"`. Put named slots on child elements with the `slot` attribute instead of Vue's `v-slot`.

Vue 3 `v-model` only handles native form tags (`<input>`, `<textarea>`, `<select>`) and Vue components. For custom elements, use explicit bindings such as `:value="name"` with `@input`, or `:open="open"` with `@open-change`.

#### Earlier versions: Vue 3.0 to 3.4

Runtime behavior matches Vue 3.5 when `isCustomElement` is configured: Vue 3.0 and later resolve DOM properties via `key in el` and listen to custom events with `@event`, and Vue 3.2 added `.prop` and `.` shorthand (such as `:open.prop="open"`).

Because `@greypan/web-ui/types/vue` relies on the `TypeEl` generic added to `DefineComponent` in Vue 3.5, omit that type reference in Vue 3.0 to 3.4. Import element classes such as `WebUiDialog` from `@greypan/web-ui` when typing `ref<WebUiDialog | null>(null)`.

```vue
<script setup lang="ts">
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/dialog'

import type { WebUiDialog } from '@greypan/web-ui'
import { ref } from 'vue'

const open = ref(false)
const dialogRef = ref<WebUiDialog | null>(null)

function onOpenChange(event: Event) {
  open.value = (event as CustomEvent<{ open: boolean }>).detail.open
}
</script>

<template>
  <web-ui-button variant="primary" @click="open = true">Open dialog</web-ui-button>
  <!-- In Vue 3.0 to 3.1, omit .prop and bind :open="open" and :noScrollLock="true" -->
  <web-ui-dialog ref="dialogRef" :open.prop="open" :noScrollLock.prop="true" @open-change="onOpenChange">
    <div slot="header">Notice</div>
    <p>Dialog content</p>
  </web-ui-dialog>
</template>
```

#### Optional: automatic component imports

Install `@greypan/unplugin-web-components` and add the plugin to your Vite configuration. Keep the `isCustomElement` configuration above, and keep the `types/vue` reference in Vue 3.5 or later (omit `types/vue` in Vue 3.0 to 3.4), and include `webUiOptimizeDeps` when using dynamic or file-based routes:

```npm
npm install -D @greypan/unplugin-web-components
```

```pnpm
pnpm add -D @greypan/unplugin-web-components
```

```bun
bun add -D @greypan/unplugin-web-components
```

```yarn
yarn add -D @greypan/unplugin-web-components
```

```ts
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...webUiOptimizeDeps] },
  plugins: [
    vue({ template: { compilerOptions: { isCustomElement: tag => tag.startsWith('web-ui-') } } }),
    unpluginWebComponents({ tagPrefix: 'web-ui', packageName: '@greypan/web-ui', sideEffects: true })
  ]
})
```

> Using `@greypan/icons` with Vite? See [Additional exports](#additional-exports) for `iconsDevPlugin()` and `withoutIconOptimizeDeps()`.

For properties, events, and complete examples, see the component documentation, such as [Button](./docs/button.md) and [Input](./docs/input.md).

## Classes

Import `@greypan/web-ui/classes.css` once in your application entry to use the shared utility classes on any container:

```ts
import '@greypan/web-ui/classes.css'
```

- `.wui-glass` adds a frosted glass background with blur, saturation, and an inner highlight border. Customize it with `--wui-glass-blur` (`8px`), `--wui-glass-saturation` (`160%`), `--wui-glass-brightness` (`1.06`), and `--wui-glass-shadow`.
- `.wui-glow` creates a progressive blur backdrop with CSS only. Use `.wui-glow` alone for radial diffusion from the center, or pair it with `.wui-glow-bottom`, `.wui-glow-top`, `.wui-glow-left`, or `.wui-glow-right` for a directional edge glow.
- `.wui-no-select` and `.wui-selectable` control text selection with zero-specificity `:where()` rules. Both set `user-select` and `-webkit-touch-callout` so controls stay non-selectable while nested text can still be copied.

### Glow tokens

| Token                           | Description                                                                                               | Default                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `--wui-glow-gradient`           | Full `background-image` value; set `none` to keep only the dual-stage blur                                | Radial or directional scrim                                        |
| `--wui-glow-direction`          | Shared gradient and blur-mask direction for directional modifiers                                         | Modifier default (`to bottom` / `to top` / `to right` / `to left`) |
| `--wui-glow-gradient-direction` | Overrides only the color scrim `linear-gradient` direction (takes precedence over `--wui-glow-direction`) | `--wui-glow-direction`                                             |
| `--wui-glow-inset`              | Inset of the glow layer relative to the host box                                                          | Outward by `--wui-glow-overhang`                                   |
| `--wui-glow-color`              | Starting color of the scrim                                                                               | `--wui-color-page`                                                 |
| `--wui-glow-blur`               | Primary `backdrop-filter` blur radius (outer feather follows at `0.35x`); set `0px` to disable blur       | `8px`                                                              |
| `--wui-glow-overhang`           | Distance the glow extends outside the host box                                                            | `28px`                                                             |
| `--wui-glow-fade`               | Total blur fade length in directional mode (should be `>= --wui-glow-overhang`)                           | `56px`                                                             |
| `--wui-glow-opacity`            | Overall opacity of the glow layer                                                                         | `1`                                                                |

## SSR

All JavaScript entry points (`@greypan/web-ui`, `@greypan/web-ui/components/*`, and `@greypan/web-ui/vite`) are safe to import in a DOM-less Node.js ESM environment without throwing `ReferenceError`.

- Calling `toast(...)` or its helpers (`toast.success`, `toast.info`, `toast.warning`, `toast.error`, `toast.close`, `toast.clear`) on the server does nothing when `document` or `window` is missing.
- Custom elements register only in the browser. During SSR, frameworks render the `<web-ui-*>` tags into HTML, and the browser upgrades them once the client bundle loads.

## Additional exports

- **`@greypan/web-ui/vite`**: Exports `webUiOptimizeDeps` for Vite `optimizeDeps.include` and `webUiCodeSplittingGroups()` for Rolldown `output.codeSplitting.groups` on Vite 8+.

For tree-shakeable built-in icon definitions to pass to `<web-ui-icon>`, install the standalone `@greypan/icons` package. Under strict package managers such as pnpm, declare `@greypan/icons` (`>=0.2.0`) directly in your project's `dependencies`/`devDependencies` before importing `@greypan/icons/vite`:

```ts
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { include: [...withoutIconOptimizeDeps(webUiOptimizeDeps)] },
  plugins: [iconsDevPlugin()]
})
```

## Agent Skill

If you build pages with an AI coding agent, install the companion `greypan-ui` skill. It teaches the agent how to use `@greypan/web-ui` components, CSS tokens, and common interaction patterns so it writes clean, consistent interfaces without rework.

### Install and update

```sh
npx skills add pan-Z2l0aHVi/mono --skill greypan-ui
```

This command installs from the GitHub repository and does not accept an npm package name. Installed skills track the `main` branch. Run this command to update later:

```sh
npx skills update
```

### What it covers

- Correct component and styling setup. It keeps the agent on public `--wui-*` tokens, loads `@greypan/web-ui/classes.css` in the right cascade order, wires Tailwind dark mode and reduced motion to `web-ui-theme`, and avoids common Vue and React binding mistakes for controlled dialogs and drawers.
- Default patterns for common UI pieces. It includes practical examples for grouped cards, frosted overlays, context menus, mobile bottom sheets, and focus outlines so generated screens stay consistent.
- Room for your own design. It only guides component usage and leaves page layout, visual tone, and state management up to you.

### Source and references

- [SKILL.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/SKILL.md) holds the main rules and pre-delivery checklist.
- [tokens-and-elevation.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/references/tokens-and-elevation.md) lists public `--wui-*` tokens, light and dark elevation pairing, and a Tailwind v4 setup template.
- [overlay-recipes.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/references/overlay-recipes.md) provides code examples for controlled dialogs, drawers, grouped cards, mobile bottom sheets, context menus, and Vue versus React bindings.

## Related packages

- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — Vite and Webpack plugin for on-demand Web Component auto-imports.
- [`@greypan/deps-reload`](https://www.npmjs.com/package/@greypan/deps-reload) — Vite and Webpack dev-server plugin for auto-reloading local dependency builds.
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — Framework-free TypeScript utilities and composable plugin builder.
- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — Lightweight browser utilities for storage, telemetry, clipboard, files, and history.
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin.

## License

MIT
