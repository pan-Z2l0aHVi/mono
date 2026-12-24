/**
 * 幂等 Custom Element 类装饰器：
 * 在调用 `customElements.define(tagName, ctor)` 前检查 `customElements.get(tagName)`。
 * 若已被其他副本注册，跳过重复定义并输出控制台版本冲突告警，防止第三方扩展误打包副本时抛出
 * `NotSupportedError` 导致宿主页面崩溃。
 */
export function customElement(tagName: string) {
  return <T extends CustomElementConstructor>(ctor: T): T => {
    if (typeof customElements === 'undefined') return ctor
    const existing = customElements.get(tagName)
    if (existing) {
      if (existing !== ctor) {
        console.warn(
          `[@greypan/web-ui] Custom element <${tagName}> is already registered by another copy; skipping duplicate definition. Externalize @greypan/web-ui via the host importmap to share a single runtime.`
        )
      }
      return ctor
    }
    customElements.define(tagName, ctor)
    return ctor
  }
}
