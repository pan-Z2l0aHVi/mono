---
'@greypan/interweave': patch
---

Convert `SettingsDialog` to a controlled `v-model:open` / `v-model:tab` / `v-model:library-sub-page` component with `AppLayout` as the single source of truth, removing the dual-sequence navigation handshake flags and synchronous echo watchers.
