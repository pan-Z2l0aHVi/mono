---
name: test-authoring
description: 新增、修改、精简或评审异步/浏览器/契约测试时调用：核对异步完成信号、退出清理、假绿与变异验证，以及夹具与断言的选型。
---

# Test Authoring

仅记录前沿模型在复杂异步与回归测试中易踩的非显然边界；框架、命令与运行时取证见宿主仓库验证文档。

## 异步完成与隔离

- **等最终承诺效果**：先注册观察再触发操作，并关联目标请求/实例；入队、落库或首个 observer 回调只证明中间阶段，不代表操作完成。
- **确定性等待与退出清理**：等待 helper 区分成功/失败/取消/超时（超时带阶段、耗时与最后读数）；多阶段等待显式传递预算；每条退出路径（成功、断言失败、抛错）释放 timer、observer、listener、帧回调并恢复共享状态，不依赖进程退出清理。
- **负向断言边界**：先证明触发进入目标路径（取消/卸载用例须先证明在途工作已启动），再断言未发生或已中止；固定 microtask 次数、若干帧或安静时间只证明所观察区间，不证明在途工作已完成。

## 保护力与防假绿

- **变异自证**：判断测试有效或精简/删除既有用例前做一次反向变异——改坏被测行为时测试必红、恢复必绿；拔掉或短路某项检查后仍全绿只说明缺少承重用例，不足以证明可删。
- **避开同义反复与失真 mock**：期望值取独立来源（fixture、手工常量、协议样例），不复用被测实现表达式；mock 须对齐真实依赖的异步阶段、超时/取消与结构化错误语义，需要验证依赖交互本身时改用真实依赖或契约测试。
- **证据核实**：收窄测试范围后用输出中的用例/文件计数证明收窄生效；改动报错文案后对比总数并同时检索新旧措辞；两方证据数字对不上时标记「未查清」继续查，不挑一支信。

## 夹具与断言

- **夹具目录分工**：运行时测试夹具（供 `*.spec.*` 导入的静态资源、SFC 样板、mock/stub 数据）统一放在 `__tests__/fixtures/`；编译期类型回归护栏（不被 Vitest 执行、由类型检查器在生产级 `types: []` 下校验）放在 `__tests__/type-fixtures/`；仅服务单个测试文件的辅助夹具直接留在对应 `__tests__/` 内，不强行套目录。
- **shoehorn 只管结构断言**（仅测试代码）：夹具只给部分字段用 `fromPartial<T>()`（字段含 string enum 等不可结构化字面量时，对单个字段按末条局部 `as` 以保留其余字段检查）；故意传错类型（错误路径、非法入参）或结构上无法匹配的浏览器/DOM 事件对象 mock 用 `fromAny<T, unknown>()`——第二个类型参数无默认值，显式给 `T` 时必须补 `unknown`，否则报 TS2558。两者入参都是对象字面量，**可空值不在它的定义域**：`T | null` 交给下一条，shoehorn 帮不上。
- **DOM 查询先回答「缺失算不算失败」**：算失败用 `query<T>(root, sel)`，抛错并带选择器；原生 `<dialog>` 用 `getDialog(el)`。缺失是合法状态用 `queryA11y<T>(el, sel)`，返回 `T | null` 交给 `expect(...).toBeNull()` 或 `if` 判断。`query` 的 `root` 收 `null | undefined`，`el.shadowRoot` 可原样传入；`web-ui` 走 `@/shared/test-utils`，app 包（interweave、demos）各自在 `@/__tests__/test-utils` 放一份极简本地 `query`，不从 `@greypan/web-ui` 公共 exports 暴露测试工具。
- **一次查询只留一个失败点**：`!` 表达「这次调用我担保非空」，`el.querySelector<T>(sel)!`、`find(...)!` 都合法，失败时栈指在本行。叠加才是问题——`el.shadowRoot!.querySelector<T>(sel)!` 担保两次，前一次失败只说 `Cannot read properties of null`，把选择器信息盖掉；`queryA11y(...)!` 则把 helper 明说的「可能没有」改成「一定有」；`?.` 链上的 `!` 同样自相矛盾（`no-non-null-asserted-optional-chain`）。这些合并成一个 checked 查询：

  ```ts
  query<T>(el.shadowRoot, sel)           // 取代 el.shadowRoot!.querySelector<T>(sel)!
  expect(queryA11y(el, sel)).toBeNull()  // 取代 queryA11y<T>(el, sel)!
  ```

  `querySelectorAll` 返回空 NodeList 而非 null，`el.shadowRoot!.querySelectorAll(sel)` 只有一个失败点，保持原样。
- **DOM 类型走泛型参数**：`el.querySelector<HTMLElement>('.x')` 把收窄交给 TS，也是上一条 `!` 可信的前提；`document.createElement('web-ui-x')` 的类型由 `HTMLElementTagNameMap` 给出，不用泛型。
- **类型系统表达不了的事实仍写 `as`**：`as const`；事件字段收窄（`event.target as HTMLElement`，`EventTarget` 没有泛型入口）；string enum 位置上的裸字符串字面量；第三方类型不完整处的桥接（`animation as CSSTransition`、`effect as KeyframeEffect`）；`as any` 逃生舱。
