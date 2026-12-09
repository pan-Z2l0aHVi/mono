# Host SDK

[English](./host.md) | [简体中文](./host.CN.md)

Host SDK（`@greypan/codeblock-sandbox`）运行在宿主页面，负责管理同源 `<iframe>` 生命周期、双向握手、主题同步、高度跟踪、加载超时保护与 console 日志转发。

## 使用 createSandboxHost 快速上手

```ts
import { createSandboxHost } from '@greypan/codeblock-sandbox'

const host = createSandboxHost({
  baseUrl: '/',
  sandboxId: 'counter',
  initialTheme: 'light',
  loadTimeout: { ms: 8000 },
  consoleBridge: {
    onConsole: entry => {
      console.log(`[${entry.level}]`, ...entry.args)
    }
  }
})

const iframe = document.createElement('iframe')
iframe.src = host.getSnapshot().src
document.body.append(iframe)

const detach = host.attach(iframe)

// 无刷新切换明暗主题
host.setTheme('dark')

// 卸载时清理
// detach()
// host.dispose()
```

## 一体化 attach 生命周期

`host.attach(frame)` 一次调用完成全部绑定：

- 自动解绑先前挂载的旧 `<iframe>` 并移除其 `load` 监听。
- 注册持久 `load` 监听（同时兼容原位 `reload()` 与 `:key` 销毁重建），并在挂载瞬间立即主动发送一次 `sync` 握手。
- 传入 `null` 等价于解绑；在换帧或 `dispose()` 之后调用旧的 `detach()` 严格幂等无副作用。

`createSandboxHost` 默认启用 `autoHeight: true`，由内置 `withAutoHeight` 在首帧与后续尺寸变更时自动写 `frame.style.height`。若宿主模板通过 `:style` / `style` 声明式控制高度，请传入 `autoHeight: false`。

## 内置 Host 插件

### withLoadTimeout

防止 iframe 加载挂起或动态 chunk 卡死。仅在 `ms` 为有限正数时启用；计时器在 `attach(frame)` 且 `status === 'loading'` 时启动。超时后状态转为 `'error'` 并锁定当前实例，忽略该实例后续晚到消息直至 `reload()`。

### withHostConsoleBridge

在首帧 URL 自动写入 `console=1` 协商参数，并在独立缓冲区（`getLogs()`、`clearLogs()`、`subscribeLogs(listener)`）中接收 Guest 端 `console.{log,info,warn,error,debug}`，不会触发 `SandboxSnapshot` 的 `subscribe` 重渲染。

## 使用 defineSandboxHost 组合自定义插件

```ts
import { defineSandboxHost, type HostPluginContext, withAutoHeight } from '@greypan/codeblock-sandbox'
import { definePlugin } from '@greypan/js-kit'

const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
  ping: () => `instance:${ctx.getInstance()}`
}))

const host = defineSandboxHost({ sandboxId: 'counter' }).use(withAutoHeight()).use(withPing).make()

host.ping()
```
