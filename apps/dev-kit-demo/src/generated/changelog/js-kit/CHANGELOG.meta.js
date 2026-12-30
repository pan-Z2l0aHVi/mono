// 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。
// 来源：markdown —— meta 是文档结构的直接投影，不含任何业务含义。
// 重新生成：跑一次宿主构建（生成挂在 md-to-meta 的 Vite 插件上）。

const meta = [
  { label: 'h1', id: 'section-1', content: "@greypan/js-kit" },
  { label: 'h2', id: 'section-2', content: "6.0.0" },
  { label: 'h3', id: 'section-3', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9cfffed: Rename the single-item queue API for clarity: <code>defineQueue</code> becomes <code>defineConsumeQueue</code>, <code>QueueOptions</code> / <code>QueueController</code> / <code>QueueConsumeResult</code> become <code>SingleQueueOptions</code> / <code>SingleQueueController</code> / <code>SingleQueueConsumeResult</code>, and the legacy <code>defineBatchEmitter</code> API (including <code>BatchEmitterOptions</code> and <code>BatchEmitterController</code>) is removed. <code>BatchSchedule</code> now uses <code>kind</code> instead of <code>mode</code> (<code>{ kind: 'microtask' }</code>, <code>{ kind: 'delay', ms }</code>)." }
    ]
  },
  { label: 'h3', id: 'section-4', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a07d4de: Add <code>defineBatchQueue</code> with immediate, microtask, macrotask, and delay batching, batch and in-flight limits, pause/resume/flush controls, per-item result promises, and void mode with <code>onBatchError</code>." }
    ]
  },
  { label: 'h3', id: 'section-5', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9200526: Improve npm package metadata (<code>description</code>, <code>keywords</code>) and README badges and related-package links for better discoverability." },
    { label: 'li', content: "4419053: Add top-level <code>types</code> field matching the root export declaration in <code>package.json</code>." }
    ]
  },
  { label: 'h2', id: 'section-6', content: "5.2.0" },
  { label: 'h3', id: 'section-7', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b70bd56: Add <code>createDelayedVisibility</code> (along with <code>DelayedVisibilityPhase</code>, <code>DelayedVisibilitySnapshot</code>, <code>DelayedVisibilityClock</code>, <code>DelayedVisibilityOptions</code>, and <code>DelayedVisibilityCore</code>) to <code>@greypan/js-kit/timer</code> and the root entry for anti-flicker delayed visibility state management with idempotent <code>dispose()</code> and safe delay clamping." }
    ]
  },
  { label: 'h2', id: 'section-8', content: "5.1.1" },
  { label: 'h3', id: 'section-9', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "f87abec: Disable JavaScript and declaration sourcemaps during CI publish builds to reduce published package size and avoid dangling source map references." }
    ]
  },
  { label: 'h2', id: 'section-10', content: "5.1.0" },
  { label: 'h3', id: 'section-11', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "a670267: Add explicit <code>./utility-types</code> type-only export and <code>./package.json</code> subpath export, and include the MIT <code>LICENSE</code> file in published tarballs." }
    ]
  },
  { label: 'h2', id: 'section-12', content: "5.0.0" },
  { label: 'h3', id: 'section-13', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "e057c53: Tighten the <code>plugin-system</code> TypeScript type system for sound composition and inference: enforce contravariant dependency typing and invariant output checking on <code>Plugin&lt;C, D></code>, reject incompatible upstream outputs and disjoint external dependencies at <code>.use()</code>, preserve base unions on optional overrides and overlapping index/template-literal keys via <code>Overwrite</code>, subtract only required known keys in <code>SubtractProvided</code>, preserve callback contextual typing in <code>make()</code>, align <code>PluginMade&lt;T></code> with overwrite semantics, and explicitly export <code>BatchEmitterOptions</code> and <code>BatchEmitterController</code> for <code>defineBatchEmitter</code>." }
    ]
  },
  { label: 'h2', id: 'section-14', content: "4.0.0" },
  { label: 'h3', id: 'section-15', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "f113d53: Tighten <code>definePlugin</code> / <code>Plugin&lt;C, D></code> type contracts and fix edge-case bugs in queue, timer, batch emitter, <code>andThen</code>, and <code>clamp</code>." },
      {
        label: 'ul',
        children: [
        {
          label: 'li',
          children: [
          { label: 'p', content: "<strong>Breaking (<code>Plugin&lt;C, D></code> / <code>definePlugin</code> / <code>PluginMade&lt;T></code>)</strong>:" },
          {
            label: 'ul',
            children: [
            { label: 'li', content: "<code>.use()</code> now verifies that upstream capabilities (<code>C</code>) satisfy downstream requirements (<code>E</code>), subtracts satisfied keys from remaining requirements, and rejects conflicting external requirements (<code>D</code> vs <code>Omit&lt;E, keyof C></code>)." },
            { label: 'li', content: "<code>.use()</code>, <code>make()</code>, and <code>PluginMade&lt;T></code> now model last-wins property overrides (<code>Overwrite</code>) instead of intersections (<code>C &amp; U</code>), and guard <code>Omit</code> against index-signature types." },
            { label: 'li', content: "<code>make()</code> now requires the <code>ctx</code> argument when <code>D</code> has required keys, while keeping <code>ctx</code> optional when <code>D</code> has no required keys." }
            ]
          }
          ]
        },
        {
          label: 'li',
          children: [
          { label: 'p', content: "<strong>Fixes</strong>:" },
          {
            label: 'ul',
            children: [
            { label: 'li', content: "<code>defineQueue</code> / <code>defineAckQueue</code>: prevent synchronous <code>onConsume</code> re-entrancy via <code>enqueue()</code> from spawning a parallel drain, and prevent synchronous <code>resume()</code> inside <code>onConsume</code> from triggering an infinite microtask retry spin." },
            { label: 'li', content: "<code>defineControllableInterval</code>: preserve accurate remaining time across repeated <code>pause()</code>/<code>resume()</code> cycles, clear the timer handle before invoking <code>callback()</code> so <code>pause()</code> inside a callback works reliably, and lazily read <code>globalThis.setTimeout</code>/<code>clearTimeout</code>." },
            { label: 'li', content: "<code>defineBatchEmitter</code>: lazily read <code>globalThis.setTimeout</code>/<code>clearTimeout</code> and check timer handles with <code>!== null</code>." },
            { label: 'li', content: "<code>andThen</code> (<code>@greypan/js-kit/rust</code>): widen error inference to <code>Result&lt;U, E1 | E2></code> while preserving 3-type-argument compatibility, and document <code>unwrap()</code> non-throwing semantics." },
            { label: 'li', content: "<code>clamp</code>: normalize <code>-0</code> results to <code>0</code>." }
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
  { label: 'h3', id: 'section-16', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "b8dd477: Complete npm package metadata (<code>keywords</code>, <code>homepage</code>, <code>bugs</code>, <code>author</code>, and <code>repository.directory</code>) to improve discoverability on npm." }
    ]
  },
  { label: 'h2', id: 'section-17', content: "3.3.0" },
  { label: 'h3', id: 'section-18', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "c1bd2ea: Add a bilingual (<code>zh-CN</code> / <code>en</code>) 12-hour relative time formatter (<code>formatRelativeTime</code>) supporting today, yesterday, two days ago, and absolute date fallbacks." }
    ]
  },
  { label: 'h2', id: 'section-19', content: "3.2.0" },
  { label: 'h3', id: 'section-20', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "7eefb10: Add <code>rust.andThen(result, next)</code> for chaining <code>Result</code> and <code>Promise&lt;Result></code> values without manual <code>await</code> boilerplate at each step." }
    ]
  },
  { label: 'h2', id: 'section-21', content: "3.1.0" },
  { label: 'h3', id: 'section-22', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "9787a15: Remove <code>\"./package.json\"</code> from the package <code>exports</code> map." }
    ]
  },
  { label: 'h2', id: 'section-23', content: "3.0.1" },
  { label: 'h3', id: 'section-24', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "3c81816: Fix <code>defineControllableInterval</code> so calling <code>stop()</code> from inside the timer callback permanently stops rescheduling." }
    ]
  },
  { label: 'h2', id: 'section-25', content: "3.0.0" },
  { label: 'h3', id: 'section-26', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    {
      label: 'li',
      children: [
      { label: 'p', content: "d0a9f32: Remove unused public APIs and simplify <code>safeCall</code>:" },
      {
        label: 'ul',
        children: [
        { label: 'li', content: "Remove <code>asyncCompose</code>, the event-emitter plugin, the Go paradigm helper, random utilities, the <code>./go</code> subpath export, and the <code>nanoid</code> dependency." },
        { label: 'li', content: "Change <code>safeCall(fn, options?)</code> to accept a zero-argument thunk with an optional <code>onError</code> handler." }
        ]
      }
      ]
    }
    ]
  },
  { label: 'h3', id: 'section-27', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "d0a9f32: Add string and number utilities for file extension detection and human-readable file size formatting." }
    ]
  },
  { label: 'h2', id: 'section-28', content: "2.0.0" },
  { label: 'h3', id: 'section-29', content: "Major Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "1e52bc4: Replace <code>defineLoopQueue</code> (removed without an alias) with <code>defineQueue</code> (removes items after <code>onConsume</code>) and <code>defineAckQueue</code> (removes items after the <code>onConsume</code> Promise fulfills). Both require <code>onConsume</code> and support optional synchronous <code>onPersist</code> snapshots (persist-before-commit, fail-closed on persistence errors) and <code>onConsumeError</code> observers." }
    ]
  },
  { label: 'h2', id: 'section-30', content: "1.6.2" },
  { label: 'h3', id: 'section-31', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "be4008b: Standardize workspace dependency externalization patterns in the package build configuration." }
    ]
  },
  { label: 'h2', id: 'section-32', content: "1.5.1" },
  { label: 'h3', id: 'section-33', content: "Patch Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "8f4643d: Audit and reorganize package dependencies." }
    ]
  },
  { label: 'h2', id: 'section-34', content: "1.3.0" },
  { label: 'h3', id: 'section-35', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "13802c0: Fix runtime bugs and TypeScript type definitions." }
    ]
  },
  { label: 'h2', id: 'section-36', content: "1.1.0" },
  { label: 'h3', id: 'section-37', content: "Minor Changes" },
  {
    label: 'ul',
    children: [
    { label: 'li', content: "4dfde81: Complete package dependency declarations and fix missing dependencies." }
    ]
  }
]

export default meta
