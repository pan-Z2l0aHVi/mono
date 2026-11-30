import { describe, expect, it } from 'vite-plus/test'
import { ref } from 'vue'

import { useMapActionStack, type EdgeTopologySnapshot, type NodeTopologySnapshot } from '../useMapActionStack'

describe('useMapActionStack', () => {
  it('纯归约节点位移，撤销归零后 hasLayoutChanges 立即恢复 false', () => {
    const nodes = ref<NodeTopologySnapshot[]>([
      { id: 't1', componentHash: 'h1', isolated: false },
      { id: 't2', componentHash: 'h1', isolated: false }
    ])
    const edges = ref<EdgeTopologySnapshot[]>([{ id: 't1::t2', sourceId: 't1', targetId: 't2' }])

    const stack = useMapActionStack({ nodes: () => nodes.value, edges: () => edges.value })
    expect(stack.hasLayoutChanges.value).toBe(false)
    expect(stack.canUndo.value).toBe(false)

    stack.recordNodeMove('t1', 40, -25)
    expect(stack.hasLayoutChanges.value).toBe(true)
    expect(stack.nodeOffsets.value.get('t1')).toEqual({ dx: 40, dy: -25 })

    stack.recordNodeMove('t1', -40, 25)
    // 净位移归零，不再触发离开守卫
    expect(stack.hasLayoutChanges.value).toBe(false)

    stack.undo()
    expect(stack.hasLayoutChanges.value).toBe(true)
    expect(stack.nodeOffsets.value.get('t1')).toEqual({ dx: 40, dy: -25 })

    stack.undo()
    expect(stack.hasLayoutChanges.value).toBe(false)
    expect(stack.canRedo.value).toBe(true)
  })

  it('所属连通分量 componentHash 变化或节点被删后自动丢弃旧偏移并惰性跳过', () => {
    const nodes = ref<NodeTopologySnapshot[]>([
      { id: 't1', componentHash: 'hash-v1', isolated: false },
      { id: 't2', componentHash: 'hash-v1', isolated: false }
    ])
    const edges = ref<EdgeTopologySnapshot[]>([])

    const stack = useMapActionStack({ nodes: () => nodes.value, edges: () => edges.value })
    stack.focusNode('t2')
    stack.recordNodeMove('t1', 80, 20)
    expect(stack.hasLayoutChanges.value).toBe(true)

    // 后端刷新后 t1 所属连通分量拓扑变化
    nodes.value = [
      { id: 't1', componentHash: 'hash-v2', isolated: false },
      { id: 't2', componentHash: 'hash-v1', isolated: false }
    ]
    expect(stack.nodeOffsets.value.has('t1')).toBe(false)
    expect(stack.hasLayoutChanges.value).toBe(false)

    // 撤销时惰性跳过失效的 moveNode，直接撤销 focusNode('t2')
    const undone = stack.undo()
    expect(undone?.type).toBe('focus')
    expect(stack.focusedNodeId.value).toBeNull()
  })

  it('搜索聚焦隐藏孤立节点时记录复合动作，一次撤销同步恢复隐藏与旧焦点', () => {
    const nodes = ref<NodeTopologySnapshot[]>([
      { id: 'main', componentHash: 'h-main', isolated: false },
      { id: 'iso', componentHash: 'h-iso', isolated: true }
    ])
    const edges = ref<EdgeTopologySnapshot[]>([])

    const stack = useMapActionStack({ nodes: () => nodes.value, edges: () => edges.value })
    stack.focusNode('main')
    stack.toggleIsolatedVisible()
    expect(stack.isolatedVisible.value).toBe(false)
    expect(stack.focusedNodeId.value).toBe('main')

    // 选中被隐藏的孤立节点 -> 自动展开孤立层并切换焦点（单条复合动作）
    stack.focusNode('iso', { revealIsolated: true })
    expect(stack.isolatedVisible.value).toBe(true)
    expect(stack.focusedNodeId.value).toBe('iso')

    // 一步撤销同时恢复隐藏态与旧焦点
    stack.undo()
    expect(stack.isolatedVisible.value).toBe(false)
    expect(stack.focusedNodeId.value).toBe('main')

    // 一步重做同时恢复展开与孤立节点焦点
    stack.redo()
    expect(stack.isolatedVisible.value).toBe(true)
    expect(stack.focusedNodeId.value).toBe('iso')
  })
})
