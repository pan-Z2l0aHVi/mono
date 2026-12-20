import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { query } from '@/shared/test-utils'

import { createMenuSession, type MenuCloseReason, type MenuSurface } from '..'

function createFakeSurface(label: string): MenuSurface {
  const panel = document.createElement('div')
  panel.dataset.testPanel = label
  const content = document.createElement('div')
  panel.append(content)
  document.body.append(panel)
  return { panel, content }
}

function createMenuItem(
  text: string,
  options?: { submenu?: boolean; disabled?: boolean; focusable?: boolean }
): HTMLElement {
  const item = document.createElement('web-ui-dropdown-item')
  item.textContent = text
  if (options?.submenu) item.setAttribute('submenu', '')
  if (options?.disabled) item.setAttribute('disabled', '')
  if (options?.focusable) {
    const shadow = item.attachShadow({ mode: 'open' })
    const btn = document.createElement('button')
    btn.setAttribute('role', 'menuitem')
    btn.textContent = text
    shadow.append(btn)
    ;(item as HTMLElement & { focusItem?: () => void }).focusItem = () => btn.focus()
  }
  return item
}

async function flushFrames(count = 2) {
  for (let i = 0; i < count; i++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }
}

const activeSessions = new Set<{ disconnect(): void }>()

function trackSession<S extends MenuSurface>(
  options: Parameters<typeof createMenuSession<S>>[0]
): ReturnType<typeof createMenuSession<S>> {
  const session = createMenuSession<S>(options)
  activeSessions.add(session)
  return session
}

afterEach(() => {
  for (const session of activeSessions) {
    try {
      session.disconnect()
    } catch {
      // 忽略测试中已手动断开或 DOM 已被移除导致的二次清理异常
    }
  }
  activeSessions.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('MenuSession', () => {
  it('打开时迁移菜单项，点击叶子项触发 leaf-click，关闭后归还宿主并调用 beforeRootCleanup', async () => {
    const host = document.createElement('div')
    const itemA = createMenuItem('Copy')
    const itemB = createMenuItem('Paste')
    host.append(itemA, itemB)
    document.body.append(host)

    const onRequestClose = vi.fn<(reason: MenuCloseReason) => void>()
    const callOrder: string[] = []
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose,
      closeOnLeafClick: true,
      hideHostChildren: true,
      beforeRootCleanup: () => {
        callOrder.push('beforeRootCleanup')
      },
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => {
          callOrder.push(`dispose:${surface.panel.dataset.testPanel}`)
          surface.panel.remove()
        }
      }
    })

    session.connect()
    expect(itemA.getAttribute('slot')).toBe('test-hidden')

    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames()

    const root = session.getRootSurface()
    expect(root).toBeDefined()
    expect(root?.content.contains(itemA)).toBe(true)
    expect(root?.content.contains(itemB)).toBe(true)

    itemA.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(onRequestClose).toHaveBeenCalledWith('leaf-click')

    session.close({ isInstant: true })
    await flushFrames()

    expect(callOrder).toEqual(['beforeRootCleanup', 'dispose:root'])
    expect(host.contains(itemA)).toBe(true)
    expect(host.contains(itemB)).toBe(true)
    expect(session.getRootSurface()).toBeUndefined()

    session.disconnect()
  })

  it('Escape 按最深 submenu 优先收起，无 submenu 时回调 escape', async () => {
    const host = document.createElement('div')
    const subParent = createMenuItem('Export', { submenu: true })
    const subChild = createMenuItem('PDF')
    subParent.append(subChild)
    host.append(subParent)
    document.body.append(host)

    const onRequestClose = vi.fn<(reason: MenuCloseReason) => void>()
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose,
      closeOnLeafClick: false,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames()

    subParent.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(subParent.hasAttribute('active')).toBe(true)
    expect(document.querySelector('[data-test-panel="sub-1"]')).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(onRequestClose).not.toHaveBeenCalled()
    expect(subParent.hasAttribute('active')).toBe(false)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(onRequestClose).toHaveBeenCalledWith('escape')

    session.disconnect()
  })

  it('closeWhenEmptied 在内容从有到无时请求 emptied 关闭，程序式空开不自动关闭', async () => {
    const host = document.createElement('div')
    document.body.append(host)

    const onRequestClose = vi.fn<(reason: MenuCloseReason) => void>()
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose,
      closeOnLeafClick: false,
      closeWhenEmptied: true,
      observeHost: true,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames()
    expect(onRequestClose).not.toHaveBeenCalled()

    const item = createMenuItem('Dynamic')
    host.append(item)
    await flushFrames()
    expect(session.hasContent()).toBe(true)
    expect(onRequestClose).not.toHaveBeenCalled()

    item.remove()
    await flushFrames()
    expect(onRequestClose).toHaveBeenCalledWith('emptied')

    session.disconnect()
  })

  it('悬停 200ms 延迟展开子菜单，移入叶子项收起深层，touch 指针事件被忽略', async () => {
    vi.useFakeTimers()
    const host = document.createElement('div')
    const subParent = createMenuItem('More', { submenu: true })
    const subChild = createMenuItem('Sub Item')
    const leaf = createMenuItem('Leaf')
    subParent.append(subChild)
    host.append(subParent, leaf)
    document.body.append(host)

    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await vi.advanceTimersByTimeAsync(50)

    // touch 指针悬停不得展开子菜单。
    const touchEnter = new Event('pointerenter')
    Object.defineProperty(touchEnter, 'pointerType', { value: 'touch' })
    subParent.dispatchEvent(touchEnter)
    await vi.advanceTimersByTimeAsync(250)
    expect(subParent.hasAttribute('active')).toBe(false)
    expect(document.querySelector('[data-test-panel="sub-1"]')).toBeNull()

    // mouse 悬停需满 200ms 延迟后展开。
    const mouseEnter = new Event('pointerenter')
    Object.defineProperty(mouseEnter, 'pointerType', { value: 'mouse' })
    subParent.dispatchEvent(mouseEnter)
    await vi.advanceTimersByTimeAsync(150)
    expect(subParent.hasAttribute('active')).toBe(false)
    await vi.advanceTimersByTimeAsync(60)
    expect(subParent.hasAttribute('active')).toBe(true)
    expect(document.querySelector('[data-test-panel="sub-1"]')).not.toBeNull()

    // 移入同级叶子项并在延迟后收起子菜单。
    const leafEnter = new Event('pointerenter')
    Object.defineProperty(leafEnter, 'pointerType', { value: 'mouse' })
    leaf.dispatchEvent(leafEnter)
    await vi.advanceTimersByTimeAsync(250)
    expect(subParent.hasAttribute('active')).toBe(false)

    session.disconnect()
  })

  it('子菜单退场窗口内重开可复用句柄且 overlay 层级计数零泄漏 (#603)', async () => {
    const host = document.createElement('div')
    const subParent = createMenuItem('Export', { submenu: true })
    const subChild = createMenuItem('PNG')
    subParent.append(subChild)
    host.append(subParent)
    document.body.append(host)

    let createdSubmenus = 0
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => {
          createdSubmenus += 1
          const surface = createFakeSurface(`sub-${level}-${createdSubmenus}`)
          // 给退场动画加一个未结束的 animation，使 closeAsync 留在退场窗口中。
          surface.panel.getAnimations = () => [fromAny<Animation, unknown>({ finished: new Promise<void>(() => {}) })]
          return surface
        },
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    const initialLayers = globalThis.__openOverlayLayerCount()
    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames()
    expect(globalThis.__openOverlayLayerCount()).toBe(initialLayers + 1)

    // 打开子菜单 -> Escape 进入异步退场窗口 -> 再次点击重开，应复用原面板不新建且层数不变。
    subParent.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(createdSubmenus).toBe(1)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(subParent.hasAttribute('active')).toBe(false)

    subParent.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(createdSubmenus).toBe(1)
    expect(subParent.hasAttribute('active')).toBe(true)
    // root + 1 个 adopted submenu 共占 2 层，重接管不得产生第 3 层泄漏。
    expect(globalThis.__openOverlayLayerCount()).toBe(initialLayers + 2)

    session.close({ isInstant: true })
    await flushFrames()
    expect(globalThis.__openOverlayLayerCount()).toBe(initialLayers)

    session.disconnect()
    expect(globalThis.__openOverlayLayerCount()).toBe(initialLayers)
  })

  it('Vue v-if 注释锚点在打开期重排与关闭归还往返中不漂移', async () => {
    const host = document.createElement('div')
    const itemA = createMenuItem('A')
    const vueAnchor = document.createComment('v-if')
    const itemB = createMenuItem('B')
    host.append(itemA, vueAnchor, itemB)
    document.body.append(host)

    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      observeHost: true,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames()

    const root = session.getRootSurface()!
    // 模拟 Vue 把注释锚点插在面板内 itemA 与 itemB 之间，并在打开期触发一次重排刷新。
    root.content.insertBefore(vueAnchor, itemB)
    const itemC = createMenuItem('C')
    host.append(itemC)
    await flushFrames()

    expect(Array.from(root.content.childNodes)).toEqual([itemA, vueAnchor, itemB, itemC])

    session.close({ isInstant: true })
    await flushFrames()
    expect(Array.from(host.children)).toEqual([itemA, itemB, itemC])

    session.disconnect()
  })

  it('disconnect 彻底释放活跃/退场子菜单、占位句柄与滚动锁', async () => {
    const host = document.createElement('div')
    const subParent = createMenuItem('Export', { submenu: true })
    const subChild = createMenuItem('SVG')
    subParent.append(subChild)
    host.append(subParent)
    document.body.append(host)

    const disposedPanels: string[] = []
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => false,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => {
          disposedPanels.push(surface.panel.dataset.testPanel ?? '')
          surface.panel.remove()
        }
      }
    })

    const initialLayers = globalThis.__openOverlayLayerCount()
    session.connect()
    session.claimPlaceholder()
    expect(globalThis.__openOverlayLayerCount()).toBe(initialLayers + 1)

    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames()
    subParent.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(document.documentElement.style.overflow).toBe('hidden')

    session.disconnect()
    expect(globalThis.__openOverlayLayerCount()).toBe(initialLayers)
    expect(document.documentElement.style.overflow).toBe('')
    expect(disposedPanels).toContain('sub-1')
    expect(disposedPanels).toContain('root')
    expect(host.contains(subParent)).toBe(true)
    expect(subParent.contains(subChild)).toBe(true)
  })

  it('syncHostState 动态同步滚动锁，deferFocusFrame 多帧重试聚焦且关闭重开取消旧帧回调', async () => {
    const host = document.createElement('div')
    const item = createMenuItem('First', { focusable: true })
    host.append(item)
    document.body.append(host)

    let scrollLockDisabled = true
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => scrollLockDisabled,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({
      isInstant: true,
      takeFocus: true,
      suppressFocusVisible: true,
      deferFocusFrame: true,
      focusRetryAttempts: 2
    })
    await flushFrames(1)

    // 动态关闭 noScrollLock 后调用 syncHostState 生效滚动锁。
    expect(document.documentElement.style.overflow).toBe('')
    scrollLockDisabled = false
    session.syncHostState()
    expect(document.documentElement.style.overflow).toBe('hidden')

    // 紧接着在 deferFocusFrame 尚未执行前关闭并以 suppressFocusVisible: false 重开，旧帧回调不得覆写焦点样式。
    const btn = query<HTMLButtonElement>(item.shadowRoot, 'button')
    const focusSpy = vi.spyOn(btn, 'focus')
    session.close({ isInstant: true })
    session.open({
      isInstant: true,
      takeFocus: true,
      suppressFocusVisible: false,
      deferFocusFrame: true,
      focusRetryAttempts: 2
    })
    await flushFrames(3)

    expect(focusSpy).toHaveBeenCalled()
    expect(item.hasAttribute('data-wui-menu-focus-suppressed')).toBe(false)

    session.disconnect()
  })

  it('根菜单退场未完成前再次 open()，恢复可见态、Escape 仲裁与动态内容同步且不被旧退场回调清理', async () => {
    const host = document.createElement('div')
    const itemA = createMenuItem('Alpha')
    host.append(itemA)
    document.body.append(host)

    let rootSurface: MenuSurface | undefined
    const onRequestClose = vi.fn<(reason: MenuCloseReason) => void>()
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose,
      closeOnLeafClick: true,
      hideHostChildren: true,
      observeHost: true,
      surface: {
        createRoot: () => {
          rootSurface = createFakeSurface('reopen-root')
          return rootSurface
        },
        createSubmenu: () => createFakeSurface('reopen-sub'),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => {
          surface.panel.remove()
        }
      }
    })

    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(2)
    expect(rootSurface).toBeDefined()
    expect(rootSurface!.panel.isConnected).toBe(true)

    // 触发非瞬时关闭，随即在退场动画完成前再次 open()。
    session.close({ isInstant: false })
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(3)

    // 面板必须仍在 DOM 中且保留菜单项，未被旧 closeRootAfterPresence 清理。
    expect(rootSurface!.panel.isConnected).toBe(true)
    expect(rootSurface!.content.contains(itemA)).toBe(true)

    // 动态追加的菜单项仍能通过恢复的内容观察器同步进根面板。
    const itemB = createMenuItem('Beta')
    host.append(itemB)
    await flushFrames(2)
    expect(rootSurface!.content.contains(itemB)).toBe(true)

    // Escape 仲裁仍有效。
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(onRequestClose).toHaveBeenCalledWith('escape')
  })

  it('ArrowRight 展开子菜单后若快速关闭重开，旧双帧聚焦回调失效且不抢占新子菜单焦点', async () => {
    const host = document.createElement('div')
    const parentItem = createMenuItem('More', { submenu: true, focusable: true })
    const childItem = createMenuItem('Sub Leaf', { focusable: true })
    parentItem.append(childItem)
    host.append(parentItem)
    document.body.append(host)

    const childFocusSpy = vi.spyOn(childItem as HTMLElement & { focusItem: () => void }, 'focusItem')
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: true,
      hideHostChildren: true,
      surface: {
        createRoot: () => createFakeSurface('arrow-root'),
        createSubmenu: () => createFakeSurface('arrow-sub'),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => {
          surface.panel.remove()
        }
      }
    })

    session.open({ isInstant: true, takeFocus: true, suppressFocusVisible: false })
    await flushFrames(2)

    const arrowRight = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    Object.defineProperty(arrowRight, 'composedPath', { value: () => [parentItem] })
    session.handleKeydown(arrowRight)

    // 在 ArrowRight 排队的双 rAF 执行前立即关闭并重开菜单，旧子菜单聚焦链必须被取消。
    session.close({ isInstant: true })
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(4)

    expect(childFocusSpy).not.toHaveBeenCalled()
  })

  it('无 root 时 close() 同步收尾不留异步竞态，且 disconnect 后复用同 root 不被旧 close 清理', async () => {
    const host = document.createElement('div')
    const item = createMenuItem('Solo')
    host.append(item)
    document.body.append(host)

    let allowCreateRoot = false
    const sharedSurface = createFakeSurface('reused-root')
    const disposeSpy = vi.fn<(surface: MenuSurface) => void>()
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => {
          if (!allowCreateRoot) return undefined
          if (!sharedSurface.panel.isConnected) document.body.append(sharedSurface.panel)
          return sharedSurface
        },
        createSubmenu: () => createFakeSurface('reused-sub'),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => {
          disposeSpy(surface)
          surface.panel.remove()
        }
      }
    })

    // 首次 createRoot 返回 undefined 时紧跟 close() 与重开，不得有异步 close 竞态清理新会话。
    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    session.close({ isInstant: true })
    session.close({ isInstant: true })
    allowCreateRoot = true
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(3)
    expect(session.getRootSurface()).toBe(sharedSurface)
    expect(disposeSpy).not.toHaveBeenCalled()

    // 关闭退场期间 disconnect() 再重连复用同一个 root，旧退场 promise 必须因 lifecycleGeneration 失效。
    session.close({ isInstant: false })
    session.disconnect()
    disposeSpy.mockClear()
    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(4)
    expect(session.getRootSurface()).toBe(sharedSurface)
    expect(disposeSpy).not.toHaveBeenCalled()
  })

  it('claimPlaceholder 在 root 尚未建立前即承接 Escape 仲裁与同帧外部点击保护', () => {
    const host = document.createElement('div')
    const item = createMenuItem('Alpha')
    host.append(item)
    document.body.append(host)

    const onRequestClose = vi.fn<(reason: MenuCloseReason) => void>()
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose,
      closeOnLeafClick: false,
      createRootTiming: 'frame',
      surface: {
        createRoot: () => createFakeSurface('root'),
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    const outsideClick = new MouseEvent('click', { bubbles: true, composed: true })
    document.body.dispatchEvent(outsideClick)
    expect(session.isEventInside(outsideClick, { respectOpenArm: true })).toBe(false)

    // 在调用 open() 之前，claimPlaceholder() 自身就应独立建立同帧外部点击防护与占位句柄。
    session.claimPlaceholder()
    expect(session.isEventInside(outsideClick, { respectOpenArm: true })).toBe(true)

    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })

    // 首帧尚未完成，root 尚未建立。
    expect(session.getRootSurface()).toBeUndefined()

    // 占位句柄在首帧完成前即应承接 Escape 仲裁。
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(onRequestClose).toHaveBeenCalledWith('escape')

    session.disconnect()
  })

  it('打开态重复 open() 时 ensureVisible 生效并恢复面板可见态', () => {
    const rafQueue: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    const host = document.createElement('div')
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = 'Item'
    host.appendChild(item)
    document.body.appendChild(host)

    const rootSurface = createFakeSurface('root')
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => rootSurface,
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    while (rafQueue.length > 0) rafQueue.shift()!(0)
    expect(rootSurface.panel.dataset.wuiPresence).toBe('open')

    // 模拟退场/隐藏后再次打开（走已打开分支的 scheduleRefresh({ ensureVisible: true })）
    rootSurface.panel.dataset.wuiPresence = 'exiting'
    rootSurface.panel.hidden = true
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    while (rafQueue.length > 0) rafQueue.shift()!(0)
    expect(rootSurface.panel.dataset.wuiPresence).toBe('open')
    expect(rootSurface.panel.hidden).toBe(false)

    session.disconnect()
  })

  it('close() 会重置尚未消费的 pendingEnsureVisible，避免下次同步误触发显隐', () => {
    let nextRafId = 0
    const rafQueue = new Map<number, FrameRequestCallback>()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      const id = ++nextRafId
      rafQueue.set(id, cb)
      return id
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => {
      rafQueue.delete(id)
    })
    const flushRaf = () => {
      while (rafQueue.size > 0) {
        const [id, cb] = rafQueue.entries().next().value!
        rafQueue.delete(id)
        cb(0)
      }
    }
    const host = document.createElement('div')
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = 'Item'
    host.appendChild(item)
    document.body.appendChild(host)

    let surfaceCount = 0
    const surfaces: MenuSurface[] = []
    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      createRootTiming: 'sync',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => {
          const surface = createFakeSurface(`root-${++surfaceCount}`)
          surfaces.push(surface)
          return surface
        },
        createSubmenu: ({ level }) => createFakeSurface(`sub-${level}`),
        positionRoot: () => {},
        positionSubmenu: () => {},
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    flushRaf()

    // 排入带 ensureVisible 的刷新，但在 rAF 执行前关闭并在同一帧内重新打开
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    session.close({ isInstant: true })
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    const latestSurface = surfaces[surfaces.length - 1]!
    latestSurface.panel.dataset.wuiPresence = 'custom'
    // 仅消费关闭前排入的那一条旧 rAF：pendingEnsureVisible 已被 close() 清零，不应回写 presence
    const [staleId, staleCb] = rafQueue.entries().next().value!
    rafQueue.delete(staleId)
    staleCb(0)
    expect(latestSurface.panel.dataset.wuiPresence).toBe('custom')

    session.disconnect()
  })

  it('close() 在退场开始前对 root 与打开中的 submenu 调用 stopPositioning，退场窗口内重开时恢复 submenu 定位', async () => {
    const host = document.createElement('div')
    const subItem = createMenuItem('Export', { submenu: true })
    subItem.append(createMenuItem('PDF'))
    host.append(subItem)
    document.body.append(host)

    const stopped: Array<{ label: string; level: number }> = []
    const submenuPositioned: number[] = []
    const rootPositioned: number[] = []
    let rootSurface: MenuSurface | undefined
    let subSurface: MenuSurface | undefined

    const session = trackSession<MenuSurface>({
      host,
      markerText: 'test-marker',
      hiddenSlot: 'test-hidden',
      createRootTiming: 'sync',
      isScrollLockDisabled: () => true,
      onRequestClose: () => {},
      closeOnLeafClick: false,
      surface: {
        createRoot: () => {
          rootSurface = createFakeSurface('root')
          rootSurface.panel.style.transitionDuration = '120ms'
          return rootSurface
        },
        createSubmenu: ({ level }) => {
          subSurface = createFakeSurface(`sub-${level}`)
          subSurface.panel.style.transitionDuration = '120ms'
          return subSurface
        },
        positionRoot: () => {
          rootPositioned.push(Date.now())
        },
        positionSubmenu: (_surface, _item, level) => {
          submenuPositioned.push(level)
        },
        stopPositioning: (surface, level) => {
          stopped.push({ label: surface.panel.dataset.testPanel ?? '', level })
        },
        disposeSurface: surface => surface.panel.remove()
      }
    })

    session.connect()
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(2)
    expect(rootSurface).toBeDefined()
    expect(rootPositioned.length).toBeGreaterThanOrEqual(1)

    // 打开 submenu
    subItem.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }))
    await flushFrames(1)
    expect(subSurface).toBeDefined()
    expect(submenuPositioned).toEqual([1])

    const rootPositionedBeforeClose = rootPositioned.length
    const submenuPositionedBeforeClose = submenuPositioned.length

    // 关闭时应立即在退场完成前停止 root 与 submenu 的定位跟踪
    session.close({ isInstant: false })
    expect(stopped).toEqual([
      { label: 'root', level: 0 },
      { label: 'sub-1', level: 1 }
    ])

    // 退场窗口内重开时，仍存活的 submenu 应随 root 一起恢复定位跟踪
    session.open({ isInstant: true, takeFocus: false, suppressFocusVisible: true })
    await flushFrames(2)
    expect(rootPositioned.length).toBeGreaterThan(rootPositionedBeforeClose)
    expect(submenuPositioned.length).toBeGreaterThan(submenuPositionedBeforeClose)

    session.close({ isInstant: true })
    session.disconnect()
  })
})
