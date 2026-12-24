---
'@greypan/web-ui': major
---

Remove the `./icons` subpath export, `iconGallery` export, and bundled icon generator from `@greypan/web-ui`. Components now consume icons from the standalone `@greypan/icons` package (`dependencies`), `webUiCodeSplittingGroups()` matches `@greypan/icons/dist/generated/*`, and the icon gallery demo section is retired.
