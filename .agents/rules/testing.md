---
paths:
  - '**/*.spec.*'
  - '**/__tests__/**'
---

# 测试夹具、shoehorn 与 DOM 查询约束

仅覆盖本仓 TypeScript / Vitest 与 DOM / type-fixtures 约定，刻意排除 `*.test.mjs` 与 `*_test.go`。

- **夹具目录分工**：运行时测试夹具（供 `*.spec.*` 导入的静态资源、SFC 样板、mock/stub 数据）统一放在 `__tests__/fixtures/`；编译期类型回归护栏（不被 Vitest 执行、由类型检查器在生产级 `types: []` 下校验）放在 `__tests__/type-fixtures/`；仅服务单个测试文件的辅助夹具留在对应 `__tests__/` 内。
- **shoehorn 结构断言（仅测试代码）**：局部对象夹具用 `fromPartial<T>()`（仅接收对象字面量、不处理 `T | null`；含 string enum 等不可结构化字面量时，对单个字段按「TS DOM 类型收窄与 `as` 例外」局部 `as` 以保留其余字段检查）；故意传错类型的 `null`/`undefined`/原始值或结构上无法匹配的浏览器/DOM 事件对象 mock 用 `fromAny<T, unknown>()`——第二个类型参数无默认值，显式给 `T` 时须补 `unknown`（否则报 TS2558）。
- **DOM 查询入口与单失败点映射**：缺失算失败用 `query<T>(root, sel)`（`root` 接受 `null | undefined`，`el.shadowRoot` 原样传入，抛错并带选择器），原生 `<dialog>` 用 `getDialog(el)`；缺失属合法状态用 `queryA11y<T>(el, sel)` 返回 `T | null` 交由 `expect(...).toBeNull()` 或分支判断。`web-ui` 走 `@/shared/test-utils`，app 包（`interweave`、demos）各自在 `@/__tests__/test-utils` 放极简本地 `query`，不从 `@greypan/web-ui` 公共 exports 暴露测试工具。单次非空担保（`el.querySelector<T>(sel)!`、`find(...)!`、以及返回空 `NodeList` 而非 `null` 的 `el.shadowRoot!.querySelectorAll(sel)`）直接保留；叠加担保合并为 checked 查询：

  ```ts
  query<T>(el.shadowRoot, sel) // 取代 el.shadowRoot!.querySelector<T>(sel)!
  expect(queryA11y(el, sel)).toBeNull() // 取代 queryA11y<T>(el, sel)!
  ```

- **TS DOM 类型收窄与 `as` 例外**：DOM 查询优先走泛型参数 `el.querySelector<HTMLElement>('.x')`；`document.createElement('web-ui-x')` 由 `HTMLElementTagNameMap` 推导，不加泛型。类型系统无法表达的事实使用 `as`：`as const`、事件字段收窄（`event.target as HTMLElement`）、string enum 位置的裸字符串字面量、第三方不完整类型桥接（`animation as CSSTransition`、`effect as KeyframeEffect`）与 `as any` 逃生舱。
