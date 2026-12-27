# section-hash

Framework-free scroll-spy URL hash synchronization and anchor recovery for long pages, documentation sites, and landing pages.

- **Zero hot-path work while scrolling**: active scroll bursts perform zero `querySelectorAll`, zero `getBoundingClientRect`, and zero `replaceHash` calls. The active section is committed once after scrolling settles (default `150ms` trailing debounce).
- **Reliable reload & deep-link recovery**: aligns to the target `#id` on mount or `hashchange`, waits for lazily mounted elements via `MutationObserver`, compensates for async layout shifts via `ResizeObserver`, and releases the lock immediately on user scroll gestures (`wheel`, `touchmove`, scroll keys, custom scrollbar `pointerdown`, or scroll drift).
- **Safe page exit & back/forward cache**: flushes via the host router adapter on `visibilitychange(hidden)`, falls back to synchronous `history.replaceState` on `pagehide` so instant reloads preserve the section, and reconciles router state on `pageshow(persisted)`.
- **SSR safe**: all lifecycle methods are no-ops when `window`/`document` are unavailable.

## Basic Usage

```ts sandbox
import { createSectionHashController } from '@greypan/browser-kit/section-hash'

const root = document.createElement('div')
root.style.cssText = 'font-family: system-ui, sans-serif; padding: 12px; display: grid; gap: 12px;'

const status = document.createElement('div')
status.style.cssText =
  'position: sticky; top: 0; padding: 8px 12px; border-radius: 8px; background: var(--wui-color-surface, #f5f5f5); border: 1px solid var(--wui-color-border, #ddd); font-size: 13px;'
status.textContent = 'Active section: (none)'

const actions = document.createElement('div')
actions.style.cssText = 'display: flex; gap: 8px; flex-wrap: wrap;'

const sectionsWrap = document.createElement('div')
sectionsWrap.style.cssText = 'display: grid; gap: 12px;'

const ids = ['overview', 'install', 'usage']
for (const id of ids) {
  const btn = document.createElement('button')
  btn.textContent = `Jump to #${id}`
  btn.onclick = () => {
    window.location.hash = `#${id}`
  }
  actions.appendChild(btn)

  const section = document.createElement('section')
  section.id = id
  section.style.cssText =
    'min-height: 220px; padding: 16px; border-radius: 10px; border: 1px dashed var(--wui-color-border, #ccc);'
  section.innerHTML = `<h2 style="margin:0 0 8px">#${id}</h2><p style="margin:0;opacity:.75">Scroll or click a button above to test anchor alignment and hash sync.</p>`
  sectionsWrap.appendChild(section)
}

root.append(status, actions, sectionsWrap)
document.body.appendChild(root)

const controller = createSectionHashController({
  getContainer: () => sectionsWrap,
  selector: 'section[id]',
  scrollMargin: 48,
  onSectionCommit: id => {
    status.textContent = `Active section: ${id ? `#${id}` : '(top)'}`
  }
})

controller.start()
```

## Integrating with Routers

Pass a custom `replaceHash` adapter so URL updates stay synchronized with your router without adding history entries or triggering scroll resets:

```ts
import { createSectionHashController, decodeHashId } from '@greypan/browser-kit/section-hash'

export function mountSectionHash(
  getContainer: () => HTMLElement | null,
  replaceRouterHash: (hash: string | undefined) => void | Promise<unknown>
) {
  const controller = createSectionHashController({
    getContainer,
    selector: 'section[id]',
    scrollMargin: target => (target?.id.startsWith('faq-') ? 96 : 80),
    replaceHash: nextHash => replaceRouterHash(decodeHashId(nextHash) || undefined)
  })
  controller.start()
  return controller
}
```

## API

### `createSectionHashController(options?)`

Creates a controller instance with `{ start, stop, syncRoute, flush, getActiveSectionId }`.

| Option                              | Type                                              | Default                    | Description                                                                                                      |
| ----------------------------------- | ------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `getContainer`                      | `() => HTMLElement \| null`                       | `undefined` (`document`)   | Limits section scanning and DOM/resize observation to a container element.                                       |
| `selector`                          | `string`                                          | `'h1[id], h2[id], h3[id]'` | CSS selector matching tracked section elements.                                                                  |
| `scrollMargin`                      | `number \| ((target?: HTMLElement) => number)`    | `0`                        | Sticky header offset (px). Function form receives `undefined` for the activation line or `target` when aligning. |
| `activationSlack`                   | `number`                                          | `16`                       | Extra viewport slack (px) added to `scrollMargin` when determining the active section.                           |
| `restoreWaitMs`                     | `number`                                          | `5000`                     | Maximum time (ms) to wait for an asynchronously mounted hash target.                                             |
| `settleWindowMs`                    | `number`                                          | `1500`                     | Maximum time (ms) to compensate for layout shifts after initial alignment.                                       |
| `scrollCommitDebounceMs`            | `number`                                          | `150`                      | Trailing debounce delay (ms) before committing the active section hash after scrolling stops.                    |
| `shouldReplaceHash`                 | `(currentId, nextId, trackedElements) => boolean` | tracked element check      | Decides whether a non-empty URL hash may be replaced by scroll sync (protects external or sub-section anchors).  |
| `shouldCancelRecoveryOnPointerDown` | `(event: PointerEvent) => boolean`                | `undefined` (`false`)      | Returns `true` when a `pointerdown` targets a custom scrollbar and should immediately release the recovery lock. |
| `replaceHash`                       | `(nextHash: string) => void \| Promise<unknown>`  | `history.replaceState`     | Host router hash replacement adapter receiving normalized `'#id'` or `''`.                                       |
| `onSectionCommit`                   | `(sectionId: string \| null) => void`             | `undefined`                | Invoked whenever the committed or aligned active section changes.                                                |

### Pure Helpers

- `resolveActiveSectionId({ sections, scrollTop, maxScrollTop, activationLine })`: returns `undefined` when `sections` is empty, `null` at page top, or the active section `id`.
- `decodeHashId(hash)`: safely decodes `#...` to an element ID without `#`, falling back on malformed percent-encoding.
- `encodeHashFragment(id)`: encodes a section ID into a `#...` fragment.
- `DEFAULT_SECTION_SELECTOR`: `'h1[id], h2[id], h3[id]'`.
