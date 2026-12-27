# section-hash

框架无关的滚动章节 URL Hash 同步与锚点定位恢复引擎，适用于长文档页、产品官网与落地页。

- **滚动热路径零开销**：活跃滚动爆发期间零 `querySelectorAll`、零 `getBoundingClientRect`、零 `replaceHash`，停顿后由尾部防抖（默认 `150ms`）单次提交。
- **可靠的刷新与直达恢复**：挂载或 `hashchange` 时精确对齐目标 `#id`；目标尚未挂载时通过 `MutationObserver` 限时等待；首次对齐后通过 `ResizeObserver` 补偿异步内容展开或图片加载引起的布局偏移；用户主动滚动、按键、拖拽自定义滚动条或滚动漂移超阈值时立即释放恢复锁。
- **安全退页与往返缓存一致**：`visibilitychange(hidden)` 走宿主路由器 `flush()`；`pagehide` 对未落盘或异步在途提交执行同步 `history.replaceState` 兜底，确保滚动后瞬时刷新也能恢复章节；往返缓存恢复（`pageshow.persisted`）时重新对齐路由器内部状态。
- **SSR 安全**：在无 `window`/`document` 的 Node 环境中所有生命周期方法均为安全空操作。

## 基础用法

```ts sandbox
import { createSectionHashController } from '@greypan/browser-kit/section-hash'

const root = document.createElement('div')
root.style.cssText = 'font-family: system-ui, sans-serif; padding: 12px; display: grid; gap: 12px;'

const status = document.createElement('div')
status.style.cssText =
  'position: sticky; top: 0; padding: 8px 12px; border-radius: 8px; background: var(--wui-color-surface, #f5f5f5); border: 1px solid var(--wui-color-border, #ddd); font-size: 13px;'
status.textContent = '当前章节：（无）'

const actions = document.createElement('div')
actions.style.cssText = 'display: flex; gap: 8px; flex-wrap: wrap;'

const sectionsWrap = document.createElement('div')
sectionsWrap.style.cssText = 'display: grid; gap: 12px;'

const ids = ['overview', 'install', 'usage']
for (const id of ids) {
  const btn = document.createElement('button')
  btn.textContent = `跳转到 #${id}`
  btn.onclick = () => {
    window.location.hash = `#${id}`
  }
  actions.appendChild(btn)

  const section = document.createElement('section')
  section.id = id
  section.style.cssText =
    'min-height: 220px; padding: 16px; border-radius: 10px; border: 1px dashed var(--wui-color-border, #ccc);'
  section.innerHTML = `<h2 style="margin:0 0 8px">#${id}</h2><p style="margin:0;opacity:.75">滚动页面或点击上方按钮，观察锚点对齐与章节同步状态。</p>`
  sectionsWrap.appendChild(section)
}

root.append(status, actions, sectionsWrap)
document.body.appendChild(root)

const controller = createSectionHashController({
  getContainer: () => sectionsWrap,
  selector: 'section[id]',
  scrollMargin: 48,
  onSectionCommit: id => {
    status.textContent = `当前章节：${id ? `#${id}` : '（页首）'}`
  }
})

controller.start()
```

## 接入 SPA 路由器

传入 `replaceHash` 适配宿主路由器，确保地址栏与路由器内部状态保持一致，不新增历史记录、不触发滚动重置：

```ts
import { createSectionHashController, decodeHashId } from '@greypan/browser-kit/section-hash'

export function mountSectionHash(
  getContainer: () => HTMLElement | null,
  replaceRouterHash: (hash: string | undefined) => void | Promise<unknown>
) {
  const controller = createSectionHashController({
    getContainer,
    selector: 'section[id]',
    scrollMargin: target => (target?.id.startsWith('faq-') ? 96 : 80),
    replaceHash: nextHash => replaceRouterHash(decodeHashId(nextHash) || undefined)
  })
  controller.start()
  return controller
}
```

## API

### `createSectionHashController(options?)`

创建控制器实例，返回 `{ start, stop, syncRoute, flush, getActiveSectionId }`。

| 配置项                              | 类型                                              | 默认值                     | 说明                                                                                 |
| ----------------------------------- | ------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `getContainer`                      | `() => HTMLElement \| null`                       | `undefined`（`document`）  | 限定扫描章节元素与监听 DOM/尺寸变化的容器。                                          |
| `selector`                          | `string`                                          | `'h1[id], h2[id], h3[id]'` | 匹配被追踪章节元素的 CSS 选择器。                                                    |
| `scrollMargin`                      | `number \| ((target?: HTMLElement) => number)`    | `0`                        | 吸顶偏移量（px）。函数形式在计算激活线时传入 `undefined`，对齐目标时传入对应元素。   |
| `activationSlack`                   | `number`                                          | `16`                       | 判定当前激活章节时的额外视口容差（px）。                                             |
| `restoreWaitMs`                     | `number`                                          | `5000`                     | 异步内容挂载等待目标元素的最长时间（ms）。                                           |
| `settleWindowMs`                    | `number`                                          | `1500`                     | 首次对齐后补偿异步布局偏移的最长时间（ms）。                                         |
| `scrollCommitDebounceMs`            | `number`                                          | `150`                      | 滚动停顿后提交 URL hash 的尾部防抖时间（ms）。                                       |
| `shouldReplaceHash`                 | `(currentId, nextId, trackedElements) => boolean` | 仅允许已追踪元素           | 判定当前非空 URL hash 是否允许被滚动同步替换，用于保护外链自定义锚点或子级深度链接。 |
| `shouldCancelRecoveryOnPointerDown` | `(event: PointerEvent) => boolean`                | `undefined`（`false`）     | 判定 `pointerdown` 是否命中自定义滚动条，命中时立即释放锚点恢复锁。                  |
| `replaceHash`                       | `(nextHash: string) => void \| Promise<unknown>`  | `history.replaceState`     | 宿主路由 hash 替换适配器，接收归一化后的 `'#id'` 或 `''`。                           |
| `onSectionCommit`                   | `(sectionId: string \| null) => void`             | `undefined`                | 每次确认提交或初始对齐活跃章节时触发。                                               |

### 纯函数导出

- `resolveActiveSectionId({ sections, scrollTop, maxScrollTop, activationLine })`：无可见章节时返回 `undefined`，位于页首返回 `null`，否则返回活跃章节 `id`。
- `decodeHashId(hash)`：安全解码 `#...` 为不含 `#` 的元素 id，非法百分号编码自动回退原串。
- `encodeHashFragment(id)`：将章节 id 编码为规范 `#...` 片段。
- `DEFAULT_SECTION_SELECTOR`：默认选择器 `'h1[id], h2[id], h3[id]'`。
