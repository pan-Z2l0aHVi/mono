import { describe, expect, it } from 'vite-plus/test'
import { ref } from 'vue'

import {
  clearSessionSavedMapOffsets,
  useMapActionStack,
  type EdgeTopologySnapshot,
  type NodeTopologySnapshot
} from '../useMapActionStack'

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

  it('saveLayoutChanges 在会话内存中保留偏移且清空未保存标记，discardLayoutChanges 仅丢弃未保存调整', () => {
    clearSessionSavedMapOffsets()
    const nodes = ref<NodeTopologySnapshot[]>([{ id: 'a', componentHash: 'h1', isolated: false }])
    const edges = ref<EdgeTopologySnapshot[]>([])

    const stack1 = useMapActionStack({ nodes: () => nodes.value, edges: () => edges.value })
    stack1.recordNodeMove('a', 30, 40)
    expect(stack1.hasLayoutChanges.value).toBe(true)

    stack1.saveLayoutChanges()
    expect(stack1.hasLayoutChanges.value).toBe(false)
    expect(stack1.nodeOffsets.value.get('a')).toEqual({ dx: 30, dy: 40 })

    // 模拟路由切换后重新挂载图谱：新实例自动恢复会话内保存的偏移，且不误报未保存变更
    const stack2 = useMapActionStack({ nodes: () => nodes.value, edges: () => edges.value })
    expect(stack2.hasLayoutChanges.value).toBe(false)
    expect(stack2.nodeOffsets.value.get('a')).toEqual({ dx: 30, dy: 40 })

    // 再次移动后点击「不保存并离开」：丢弃本次增量，保留上次保存的偏移
    stack2.recordNodeMove('a', 10, -5)
    expect(stack2.hasLayoutChanges.value).toBe(true)
    stack2.discardLayoutChanges()
    expect(stack2.hasLayoutChanges.value).toBe(false)
    expect(stack2.nodeOffsets.value.get('a')).toEqual({ dx: 30, dy: 40 })

    clearSessionSavedMapOffsets()
  })
})
