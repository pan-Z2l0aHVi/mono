// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'
import { computed, ref } from 'vue'

import type { ResourceView } from '@/stores/library'

import type { FocusNavigator } from '../focus-navigator'
import { CONTEXT_MENU_LONG_PRESS_MS } from '../resource-context-menu'
import { useResourceListInteractions } from '../use-resource-list-interactions'

function makeResource(id = 'r1'): ResourceView {
  return fromPartial<ResourceView>({
    id,
    title: `资源 ${id}`,
    available: true,
    sources: [],
    tags: [],
    tagNames: []
  })
}

function makePointerEvent(
  overrides: { button?: number; clientX?: number; clientY?: number; timeStamp?: number; pointerType?: string } = {}
): PointerEvent {
  return fromPartial<PointerEvent>({
    button: overrides.button ?? 0,
    clientX: overrides.clientX ?? 100,
    clientY: overrides.clientY ?? 100,
    timeStamp: overrides.timeStamp ?? 1000,
    pointerType: overrides.pointerType ?? 'touch',
    target: null,
    stopPropagation: vi.fn<() => void>()
  })
}

function createHarness() {
  const resource = makeResource('r1')
  const onSelect = vi.fn<(item: ResourceView) => void>()
  const interactions = useResourceListInteractions({
    rowsRef: ref(null),
    contextMenuRef: ref(undefined),
    resources: () => [resource],
    activeResourceId: () => null,
    activeIndex: computed(() => 0),
    checkedIds: () => [],
    checkedSet: computed(() => new Set<string>()),
    selectionMode: () => false,
    navigator: fromPartial<FocusNavigator>({
      navigateToIndex: vi.fn<() => void>(),
      focusIndex: vi.fn<() => Promise<void>>(async () => {})
    }),
    rowElementAt: () => null,
    resourceForRow: () => resource,
    resolveDefaultOpenWith: async () => '',
    resolveDefaultOpenWithIcon: async () => null,
    onActivate: vi.fn<() => void>(),
    onSelect,
    onModifierSelect: vi.fn<() => void>(),
    onSetChecked: vi.fn<() => void>(),
    onOpenDefault: vi.fn<() => void>(),
    onShowInFileManager: vi.fn<() => void>(),
    onCopy: vi.fn<() => void>(),
    onDownload: vi.fn<() => void>(),
    onCopyLocation: vi.fn<() => void>(),
    onSetWallpaper: vi.fn<() => void>(),
    onStartRename: vi.fn<() => void>(),
    onEditTags: vi.fn<() => void>(),
    onDelete: vi.fn<() => void>(),
    onDeleteSelected: vi.fn<() => void>(),
    onDetail: vi.fn<() => void>(),
    onRecover: vi.fn<() => void>()
  })
  return { resource, onSelect, interactions }
}

describe('useResourceListInteractions clickGuard threshold alignment', () => {
  it('慢轻点（低于 CONTEXT_MENU_LONG_PRESS_MS 且无位移）不误吞行点击', () => {
    const { resource, onSelect, interactions } = createHarness()

    interactions.handleSweepStart(makePointerEvent({ timeStamp: 1000 }))
    interactions.handlePointerUp(makePointerEvent({ timeStamp: 1000 + CONTEXT_MENU_LONG_PRESS_MS - 1 }))
    interactions.onRowSelect(resource)

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(resource)
  })

  it('按住达到或超过 CONTEXT_MENU_LONG_PRESS_MS 时抑制随后的行点击', () => {
    const { resource, onSelect, interactions } = createHarness()

    interactions.handleSweepStart(makePointerEvent({ timeStamp: 1000 }))
    interactions.handlePointerUp(makePointerEvent({ timeStamp: 1000 + CONTEXT_MENU_LONG_PRESS_MS }))
    interactions.onRowSelect(resource)

    expect(onSelect).not.toHaveBeenCalled()
  })

  it('短按但指针位移超过拖动阈值时仍抑制随后的行点击', () => {
    const { resource, onSelect, interactions } = createHarness()

    interactions.handleSweepStart(makePointerEvent({ clientX: 100, clientY: 100, timeStamp: 1000 }))
    interactions.handlePointerMove(makePointerEvent({ clientX: 112, clientY: 100, timeStamp: 1040 }))
    interactions.handlePointerUp(makePointerEvent({ clientX: 112, clientY: 100, timeStamp: 1080 }))
    interactions.onRowSelect(resource)

    expect(onSelect).not.toHaveBeenCalled()
  })
})
