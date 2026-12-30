// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/browser-kit" },
  { label: 'h2', id: 'section-2', content: "5.0.0" },
  { label: 'h3', id: 'section-3', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9cfffed: Rename <code>batch-track</code> transport chunk limits from <code>maxBatchKB</code> / <code>maxBatchSize</code> to <code>maxChunkKB</code> / <code>maxChunkItems</code> so they are distinct from batch queue sizing." }
    ]
  },
  { label: 'h3', id: 'section-4', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "6072960: Export dynamic <code>canUseDOM()</code> and <code>isBrowserOrWorker()</code> runtime environment guards from <code>@greypan/browser-kit/env</code> (and the root entry), and converge internal SSR/DOM checks to use them alongside <code>globalThis</code> feature detection." },
    { label: 'li', content: "e5b6239: Add framework-agnostic <code>section-hash</code> module (<code>@greypan/browser-kit/section-hash</code>) for debounced scroll-spy URL hash synchronization and anchor recovery." }
    ]
  },
  { label: 'h3', id: 'section-5', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a07d4de: Refactor tracker batch collection to use the shared batch queue scheduler while preserving chunking, persistence shape, retry semantics, and synchronous stop flushing." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "e3c86fe: Harden file and tracker helpers for DOM-less Node.js / SSR environments:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Guard <code>downloadFile</code> and <code>beaconTransport</code> to return cleanly without throwing when <code>window</code> or <code>document</code> is unavailable." },
        { label: 'li', content: "Reject <code>getImageInfo</code> with a descriptive error when <code>Image</code> is unavailable." },
        { label: 'li', content: "Switch <code>isValidBase64</code> from <code>window.atob</code> to <code>globalThis.atob</code>." },
        { label: 'li', content: "Add <code>Blob#arrayBuffer()</code> fallbacks for <code>fileToBase64</code> and <code>isSameFileType</code> (<code>getFileHeader</code>) when <code>FileReader</code> is unavailable." }
        ]
      }
      ]
    },
    { label: 'li', content: "9200526: Improve npm package metadata (<code>description</code>, <code>keywords</code>) and README badges and related-package links for better discoverability." },
    { label: 'li', content: "4419053: Add top-level <code>types</code> field matching the root export declaration in <code>package.json</code>." },
    { label: 'li', content: "Updated dependencies [9200526]" },
    { label: 'li', content: "Updated dependencies [a07d4de]" },
    { label: 'li', content: "Updated dependencies [9cfffed]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [4419053]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@6.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-6', content: "4.2.0" },
  { label: 'h3', id: 'section-7', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b70bd56: Add the <code>@greypan/browser-kit/expanding-field</code> subpath and root export providing <code>bindExpandingField</code> (along with <code>ExpandingFieldBinding</code> and <code>ExpandingFieldHandle</code>) to coordinate focus restoration, outside-blur dismissal, sibling-control clicks, and Escape handling for expandable toolbar fields." }
    ]
  },
  { label: 'h3', id: 'section-8', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [b70bd56]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.2.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-9', content: "4.1.1" },
  { label: 'h3', id: 'section-10', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f87abec: Disable JavaScript and declaration sourcemaps during CI publish builds to reduce published package size and avoid dangling source map references." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [f87abec]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.1.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-11', content: "4.1.0" },
  { label: 'h3', id: 'section-12', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a670267: Export <code>./package.json</code> subpath, switch internal <code>@greypan/js-kit</code> dependency to a caret range (<code>workspace:^</code>), include the MIT <code>LICENSE</code> file in published tarballs, and remove stale DOM events wording from READMEs." }
    ]
  },
  { label: 'h3', id: 'section-13', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [a670267]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-14', content: "4.0.1" },
  { label: 'h3', id: 'section-15', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [e057c53]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@5.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-16', content: "4.0.0" },
  { label: 'h3', id: 'section-17', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "f113d53: Tighten the public plugin composition types returned by tracker plugin factories (<code>defineTracker</code>, <code>defineBatchTrack</code>, <code>defineLastWords</code>, <code>defineOfflineRestore</code>, <code>definePageErrors</code>)." },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Composing plugins with <code>.use()</code> now enforces capability compatibility, subtracts satisfied requirements, and models overridden members (such as <code>track</code> and <code>flush</code>) with last-wins types instead of intersections." },
        { label: 'li', content: "Calling <code>.make()</code> on plugins with required context capabilities now requires passing the matching context argument." }
        ]
      }
      ]
    },
    {
      label: 'li',
      children: [
      { label: 'p', content: "8c4d1cf: Deepen <code>@greypan/browser-kit</code> architecture for v4.0.0 across <code>env</code>, <code>storage</code>, <code>history-nav</code>, <code>shortcut</code>, and <code>tracker</code>:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "<strong>Breaking (<code>shortcut</code>)</strong>: Remove <code>@greypan/browser-kit/shortcut</code> (<code>on</code>/<code>off</code>) and migrate all internal callers to native <code>addEventListener</code>." },
        { label: 'li', content: "<strong>Breaking (<code>storage</code>)</strong>: Export composable deep core <code>defineStorage(type, options)</code> (built on <code>definePlugin</code>) with <code>defineLocal</code>/<code>defineSession</code>/<code>local</code>/<code>session</code> as cached presets; remove public <code>clearUseless()</code> (expired entries remain auto-swept on <code>QuotaExceededError</code>); fix <code>has(null) === true</code>, <code>watch()</code> <code>storageArea</code> / <code>e.key === null</code> / SSR safety, and <code>clear()</code> fast path." },
        {
          label: 'li',
          children: [
          { label: 'p', content: "<strong>Breaking (<code>tracker</code>)</strong>:" },
          {
            label: 'ul',
            children: [
            { label: 'li', content: "Remove <code>computeDataSize</code> from public <code>TrackCapability</code> / <code>Tracker</code>." },
            { label: 'li', content: "Align <code>definePageErrors</code> event envelope to <code>{ event: 'page_error', timestamp, payload: { ...metadata, error } }</code> and add synchronous re-entrancy protection." },
            { label: 'li', content: "Introduce 3-state <code>stop()</code> lifecycle (<code>active -> stopping -> stopped</code>) with <code>stop(): void</code> (pauses queue, flushes batch buffers to persisted outbox with zero network, freezes persistence) and <code>stop({ flush: true }): Promise&lt;void></code>." },
            { label: 'li', content: "Make <code>.use()</code> plugin registration order completely order-independent via private <code>WeakMap</code> internal hooks (<code>wrapTrack</code>, <code>wrapFlush</code>, <code>onStop</code>)." },
            { label: 'li', content: "Upgrade <code>defineBatchTrack</code> to O(N) pre-serialization with dirty-item isolation (<code>onDrop</code>), linear chunking by <code>maxBatchSize</code> (default <code>2000</code>) and <code>maxBatchKB</code> (default <code>64</code>), and opt-in <code>dropOversized</code> (default <code>false</code>)." }
            ]
          }
          ]
        },
        {
          label: 'li',
          children: [
          { label: 'p', content: "<strong>Improvements (<code>env</code>, <code>history-nav</code>)</strong>:" },
          {
            label: 'ul',
            children: [
            { label: 'li', content: "Make all 17 <code>env</code> flags SSR/Node 20-safe (optional chaining when <code>navigator</code> is undefined, <code>SecurityError</code>-safe <code>isIframe</code>, <code>typeof matchMedia === 'function'</code> guard in <code>isPWA</code>) with a dual-track static/live contract." },
            { label: 'li', content: "Refactor <code>history-nav</code> into a private pure stack state machine + closure factory with chained-safe <code>dispose()</code>, <code>init -> dispose -> re-init</code> support, and <code>namespace</code> mismatch warning." }
            ]
          }
          ]
        }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-18', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b8dd477: Complete npm package metadata (<code>keywords</code>, <code>homepage</code>, <code>bugs</code>, <code>author</code>, and <code>repository.directory</code>) to improve discoverability on npm." },
    { label: 'li', content: "Updated dependencies [b8dd477]" },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [f113d53]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@4.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-19', content: "3.1.3" },
  { label: 'h3', id: 'section-20', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [c1bd2ea]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.3.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-21', content: "3.1.2" },
  { label: 'h3', id: 'section-22', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f966cdc: Remove the unused <code>remeda</code> dependency." }
    ]
  },
  { label: 'h2', id: 'section-23', content: "3.1.1" },
  { label: 'h3', id: 'section-24', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [7eefb10]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.2.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-25', content: "3.1.0" },
  { label: 'h3', id: 'section-26', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9787a15: Remove <code>\"./package.json\"</code> from the package <code>exports</code> map." }
    ]
  },
  { label: 'h3', id: 'section-27', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "8cb3f56: Release offline, page-exit, and page-error listeners through a composable, idempotent tracker <code>stop()</code> method." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [9787a15]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-28', content: "3.0.1" },
  { label: 'h3', id: 'section-29', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [3c81816]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.0.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-30', content: "3.0.0" },
  { label: 'h3', id: 'section-31', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "d0a9f32: Clean up duplicated and transport-specific public utilities:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Rename <code>maxBeaconSize</code> to <code>maxBatchKB</code>." },
        { label: 'li', content: "Remove <code>sleep</code>, <code>sleepSync</code>, and <code>defer</code>." },
        { label: 'li', content: "Move <code>getFileExtension</code> and <code>formatFileSize</code> to <code>@greypan/js-kit</code>." }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-32', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d0a9f32: Expose narrow tracker capability interfaces (<code>TrackCapability</code>, <code>FlushCapability</code>, and <code>PauseCapability</code>) so plugins depend only on the tracker methods they use." },
    { label: 'li', content: "d0a9f32: Add a <code>definePageErrors()</code> plugin to the Tracker that collects uncaught errors and unhandled promise rejections with error-count limits, signature deduplication, and message/stack truncation." }
    ]
  },
  { label: 'h3', id: 'section-33', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [d0a9f32]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@3.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-34', content: "2.2.0" },
  { label: 'h3', id: 'section-35', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c310d9f: Add the <code>transport</code> option to <code>defineTracker</code> for custom single-entry delivery functions <code>(item: object) => Promise&lt;void> | void</code> replacing the default <code>sendBeacon()</code> / <code>fetch(keepalive)</code> adapter." }
    ]
  },
  { label: 'h2', id: 'section-36', content: "2.1.0" },
  { label: 'h3', id: 'section-37', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "ab8dfb7: Add the <code>history-nav</code> module (<code>defineHistoryNav</code>) to track real browser history navigation (<code>canGoBack</code>, <code>canGoForward</code>, <code>currentEntry</code>, <code>entries()</code>, <code>currententrychange</code>) with <code>sessionStorage</code> persistence and an idempotent <code>dispose()</code> hook." }
    ]
  },
  { label: 'h2', id: 'section-38', content: "2.0.0" },
  { label: 'h3', id: 'section-39', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "1e52bc4: Overhaul Tracker persistence and retry behavior: preserve duplicate event payloads independently, serialize normal delivery, retain failed events until <code>resume()</code>, reconnect, or next initialization, and avoid flushing restored <code>localStorage</code> entries while offline on startup. The <code>localStorage</code> persistence adapter degrades best-effort to memory-only when storage is unavailable, and <code>persistenceKey</code> defaults to the current URL." }
    ]
  },
  { label: 'h3', id: 'section-40', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [1e52bc4]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@2.0.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-41', content: "1.7.6" },
  { label: 'h3', id: 'section-42', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "32d3366: Stabilize browser tracker tests under MSW request interception." }
    ]
  },
  { label: 'h2', id: 'section-43', content: "1.7.2" },
  { label: 'h3', id: 'section-44', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "be4008b: Move <code>msw</code> from <code>peerDependencies</code> to <code>devDependencies</code> and standardize workspace dependency externalization." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [be4008b]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.6.2" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-45', content: "1.6.1" },
  { label: 'h3', id: 'section-46', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "8f4643d: Audit and reorganize package dependencies." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [8f4643d]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.5.1" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-47', content: "1.5.0" },
  { label: 'h3', id: 'section-48', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "874638d: Refactor the tracker and storage modules." }
    ]
  },
  { label: 'h2', id: 'section-49', content: "1.4.0" },
  { label: 'h3', id: 'section-50', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "13802c0: Fix runtime bugs and TypeScript type definitions." },
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [13802c0]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.3.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-51', content: "1.2.0" },
  { label: 'h3', id: 'section-52', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "4dfde81: Complete package dependency declarations and fix missing dependencies." }
    ]
  },
  { label: 'h3', id: 'section-53', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "Updated dependencies [4dfde81]" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "@greypan/js-kit@1.1.0" }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h2', id: 'section-54', content: "1.1.0" },
  { label: 'h3', id: 'section-55', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "Add <code>getViewportSize</code> to read the current viewport dimensions." }
    ]
  }
]

export default meta
