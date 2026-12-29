---
'@greypan/interweave': patch
---

- Integrate the internal `@greypan/http` client foundation into the desktop frontend (`QueryClient` now uses `createAppQueryClientConfig` with normalized `AppHttpError` handling and up to 2 retries for transient failures; route intent prefetch keeps `retry: false` and `silentError: true`; lazy `services/api` client setup added).
