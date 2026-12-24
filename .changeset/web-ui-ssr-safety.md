---
'@greypan/web-ui': patch
---

Guard `import.meta.env.DEV` checks and imperative `toast` creation (`createToast`) against DOM-less Node.js / SSR environments so importing the root entry, component subpaths, icons, and Vite entry or invoking `toast` during SSR no longer throws.
