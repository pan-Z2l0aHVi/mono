---
'@greypan/interweave': minor
---

BREAKING: 升级扩展宿主至 Manifest v1 规范，移除 `builtin-components.ts` 静态加载路径与 `builtin:` 伪协议，主前端不再打包内置编辑器资产，修复 `import.go` 后端二进制路径校验与权限、`assets.go` 模块访问控制、`transformIndexHtml` `importmap` 注入顺序以及 `interweave-demo` 相对 `base: './'` 动态 `import()` 路径解析。
