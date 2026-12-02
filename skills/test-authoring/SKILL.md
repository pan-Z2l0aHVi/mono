---
name: test-authoring
description: 新增、修改、精简或评审异步/浏览器/契约测试时调用：核对异步完成信号、退出清理、假绿与变异验证纪律。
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

## 夹具类型

- **用 shoehorn 替代断言**：夹具只提供部分字段时用 `fromPartial<T>()`，故意传错类型（错误路径、非法入参）时用 `fromAny<T, unknown>()`。`fromAny` 第二个类型参数无默认值，显式给 `T` 时必须补 `unknown`，否则报 TS2558。
- **DOM 类型走泛型参数**：`el.querySelector<HTMLElement>('.x')`，把类型收窄交给 TS；不要写 `el.querySelector('.x') as HTMLElement`，那是一次不受检查的整体断言。`document.createElement('web-ui-x')` 的类型已由 `HTMLElementTagNameMap` 给出，连泛型都不用给。
- **`!` 的边界是「有没有别处已经声明过可空」**：调用方自己确认元素存在时，`el.querySelector<HTMLElement>('.x')!` 可以接受——泛型已经由 TS 校验过类型，`!` 只去掉 `null`。反过来，凡是**已经声明可能缺失**的地方都不许用 `!` 抹掉：`queryA11y(...)` 返回 `T | null`、`?.` 链、以及任何 `Element | null` 的中间结果。补 `!` 不会让缺失消失，只会把它推到下游变成 `Cannot read properties of null`，连选择器和失败位置一起丢掉；`?.` 链上补 `!` 还会撞 `no-non-null-asserted-optional-chain`。
- **shadow root 上的查询优先走 helper**（`@/shared/test-utils`）：必须存在时 `query<T>(el.shadowRoot, sel)`，原生 `<dialog>` 用 `getDialog(el)`，缺失即抛错并带选择器；允许缺失时 `queryA11y<T>(el, sel)`，返回 `T | null`。`query` 的 `root` 已接受 `null | undefined`，所以 `el.shadowRoot!` 那层断言是多余的。app 包（如 interweave）没有这份 helper，直查即可，不必为一个查询在应用层复制一份。不要再在测试文件里手写同形的本地 `query`。
- **这些位置仍写 `as`**：`as const`；事件字段收窄（`event.target as HTMLElement`——`EventTarget` 没有泛型入口）；string enum 位置上的裸字符串字面量；第三方类型不完整处的桥接（`animation as CSSTransition`、`effect as KeyframeEffect`）；`as any` 逃生舱。这些 `as` 表达的是运行期事实或 TS 限制，换成泛型或 shoehorn 只会制造噪音或类型错误。
