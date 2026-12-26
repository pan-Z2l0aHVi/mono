# @greypan/web-ui

<img src="https://cdn.greypan.com/markdown/bo-transparent.png" alt="web-ui-logo" width="160" />

[![npm version](https://img.shields.io/npm/v/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/web-ui)](https://www.npmjs.com/package/@greypan/web-ui)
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

When using on-demand imports, also import imperative APIs (such as `toast`, `imagePreview`, and `shake`) from their `@greypan/web-ui/components/*` subpaths—value imports from the root `@greypan/web-ui` barrel pull in all component registrations via side effects (`import type` is unaffected). For Vite 8+ (Rolldown) projects, `@greypan/web-ui/vite` also exports `webUiCodeSplittingGroups()` to consolidate shared runtime chunks.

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

For properties, events, and complete examples, see the component documentation, such as [Button](./docs/button.md) and [Input](./docs/input.md).

## Classes

Import `@greypan/web-ui/classes.css` once in your application entry to use the shared utility classes on any container:

```ts
import '@greypan/web-ui/classes.css'
```

- **`.wui-glass`**: Frosted glass surface with backdrop blur, saturation, and subtle border highlight. Customize via `--wui-glass-blur` (`8px`), `--wui-glass-saturation` (`160%`), `--wui-glass-brightness` (`1.06`), and `--wui-glass-shadow`.
- **`.wui-glow`**: Pure-CSS dual-stage progressive blur and scrim backdrop behind a container. Use `.wui-glow` alone for radial center-outward diffusion, or pair with `.wui-glow-bottom`, `.wui-glow-top`, `.wui-glow-left`, or `.wui-glow-right` for directional edge glow.
- **`.wui-no-select` / `.wui-selectable`**: Zero-specificity (`:where()`) selection utilities pairing `user-select` with `-webkit-touch-callout` so interactive chrome stays non-selectable while nested content text can opt back into selection.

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

- **Imperative APIs on the server**: Calls such as `toast(...)` and its helpers (`toast.success`, `toast.info`, `toast.warning`, `toast.error`, `toast.close`, `toast.clear`) safely no-op when `document` / `window` are unavailable.
- **Custom element registration & hydration**: Custom elements are registered only in the browser when component modules evaluate there. During SSR, frameworks render the `<web-ui-*>` host tags into HTML, and the browser upgrades and hydrates them once the client bundle loads.

## Additional exports

- **`@greypan/web-ui/vite`**: Exports `webUiOptimizeDeps` for Vite `optimizeDeps.include` and `webUiCodeSplittingGroups()` for Rolldown `output.codeSplitting.groups` on Vite 8+.

For tree-shakeable built-in icon definitions to pass to `<web-ui-icon>`, install the standalone `@greypan/icons` package.

## Agent Skill

This repository ships the `greypan-ui` Agent Skill for AI coding agents working on projects that depend on `@greypan/web-ui` or explicitly reference `@greypan/web-ui` / `greypan-ui`. It provides minimal technical contracts and a default aesthetic baseline for overlays and grouped containers while leaving main-page layout and creative direction unconstrained.

### Install and update

```sh
npx skills add pan-Z2l0aHVi/mono --skill greypan-ui
```

Installed skills track the `main` branch and can be updated later with:

```sh
npx skills update
```

`npx skills add` installs from a GitHub repository source rather than an npm package name.

### What it covers

- **Hard contracts**: Public `--wui-*` tokens only (no `--wui-internal-*`), importing `@greypan/web-ui/classes.css` in `layer(components)` after Tailwind, wiring Tailwind `dark:` / `motion-reduce:` to `web-ui-theme`, `controlled` `web-ui-dialog` / `web-ui-drawer` with `event.target === event.currentTarget`, Vue `.prop` bindings / `portal` / `event.composedPath()`, and accessibility labels.
- **Default aesthetic baseline**: `Elevated Grouped` surface hierarchy, frosted glass overlay cards, grouped cards with `inset hairline` dividers, neutral `state layer`, `focus-ring budget`, and narrow-viewport bottom-sheet `Drawer` adaptation.
- **Unrestricted areas**: Main-page layout, information architecture, visual tone, and framework/state architecture remain completely open.

### Source and references

- [SKILL.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/SKILL.md): Entry rules, hard contracts, default aesthetic baseline, unrestricted zones, and pre-delivery checklist.
- [tokens-and-elevation.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/references/tokens-and-elevation.md): Public `--wui-*` token role index, `Elevated Grouped` elevation hierarchy, and Tailwind v4 `global.css` wiring template.
- [overlay-recipes.md](https://github.com/pan-Z2l0aHVi/mono/blob/main/skills/greypan-ui/references/overlay-recipes.md): Controlled `Dialog` / `Drawer` / grouped card / mobile bottom sheet / `ContextMenu` recipes and Vue vs. React binding cheatsheet.

## License

MIT
