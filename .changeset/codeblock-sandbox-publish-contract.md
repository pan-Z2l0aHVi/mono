---
'@greypan/codeblock-sandbox': minor
---

Export `./package.json` subpath, declare semver `peerDependencies` (`lit: ^3.0.0`, `vite: >=5.0.0`) instead of workspace catalog aliases, switch internal dependencies to caret ranges (`workspace:^`), narrow `sideEffects` to `["./dist/client.mjs"]`, include the MIT `LICENSE` file in published tarballs, and document `lit` installation in READMEs.
