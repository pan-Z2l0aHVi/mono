import { computed, ref, type ComputedRef, type Ref } from 'vue'

export type MapAction =
  | {
      type: 'focus'
      prevNodeId: string | null
      nextNodeId: string | null
      prevEdgeId: string | null
      nextEdgeId: string | null
    }
  | {
      type: 'moveNode'
      nodeId: string
      dx: number
      dy: number
      componentHash: string
    }

export interface NodeTopologySnapshot {
  id: string
  componentHash: string
  isolated: boolean
}

export interface EdgeTopologySnapshot {
  id: string
  sourceId: string
  targetId: string
}

export interface NodeOffset {
  dx: number
  dy: number
}

const DISPLACEMENT_EPSILON = 0.5
const MAX_STACK_LENGTH = 200

export interface SavedNodeOffset extends NodeOffset {
  componentHash: string
}

/** App 运行期内存保留的图谱节点偏移（不持久化到磁盘，重启 App 后自动恢复默认）。 */
const sessionSavedOffsets = ref<Map<string, SavedNodeOffset>>(new Map())

export function clearSessionSavedMapOffsets(): void {
  sessionSavedOffsets.value = new Map()
}

/**
 * 图谱会话内操作栈（只追加、纯归约）：
 * - 节点偏移严格由 stack[0..cursor] 中存活且 componentHash 未变的 moveNode 纯归约；
 * - hasLayoutChanges 严格由净存活位移 |Σdx| > ε || |Σdy| > ε 派生；
 * - Undo/Redo 遇已删除节点或拓扑已变的无效步骤自动惰性跳过。
 */
export function useMapActionStack(options: {
  nodes: () => readonly NodeTopologySnapshot[]
  edges: () => readonly EdgeTopologySnapshot[]
}) {
  const stack: Ref<MapAction[]> = ref([])
  const cursor = ref(-1)

  const focusedNodeId = ref<string | null>(null)
  const focusedEdgeId = ref<string | null>(null)

  const nodeMap = computed(() => {
    const m = new Map<string, NodeTopologySnapshot>()
    for (const n of options.nodes()) m.set(n.id, n)
    return m
  })

  const edgeMap = computed(() => {
    const m = new Map<string, EdgeTopologySnapshot>()
    for (const e of options.edges()) m.set(e.id, e)
    return m
  })

  /** 仅归约当前操作栈中存活且所属连通分量拓扑未变的未保存节点偏移。 */
  const stackOffsets: ComputedRef<ReadonlyMap<string, NodeOffset>> = computed(() => {
    const offsets = new Map<string, NodeOffset>()
    const live = nodeMap.value
    const end = Math.min(cursor.value, stack.value.length - 1)
    for (let i = 0; i <= end; i++) {
      const action = stack.value[i]
      if (!action || action.type !== 'moveNode') continue
      const node = live.get(action.nodeId)
      if (!node || node.componentHash !== action.componentHash) continue
      const prev = offsets.get(action.nodeId)
      if (prev) {
        prev.dx += action.dx
        prev.dy += action.dy
      } else {
        offsets.set(action.nodeId, { dx: action.dx, dy: action.dy })
      }
    }
    return offsets
  })

  /** 合并会话内已保存偏移与当前未保存偏移。 */
  const nodeOffsets: ComputedRef<ReadonlyMap<string, NodeOffset>> = computed(() => {
    const offsets = new Map<string, NodeOffset>()
    const live = nodeMap.value
    for (const [nodeId, saved] of sessionSavedOffsets.value.entries()) {
      const node = live.get(nodeId)
      if (!node || node.componentHash !== saved.componentHash) continue
      offsets.set(nodeId, { dx: saved.dx, dy: saved.dy })
    }
    for (const [nodeId, delta] of stackOffsets.value.entries()) {
      const prev = offsets.get(nodeId)
      if (prev) {
        prev.dx += delta.dx
        prev.dy += delta.dy
      } else {
        offsets.set(nodeId, { dx: delta.dx, dy: delta.dy })
      }
    }
    return offsets
  })

  /** 严格从当前未保存的净存活位移派生：撤销归零、保存或节点被删后自动恢复 false。 */
  const hasLayoutChanges = computed(() => {
    for (const off of stackOffsets.value.values()) {
      if (Math.abs(off.dx) > DISPLACEMENT_EPSILON || Math.abs(off.dy) > DISPLACEMENT_EPSILON) {
        return true
      }
    }
    return false
  })

  function isNodeLive(id: string | null | undefined): boolean {
    if (!id) return false
    return nodeMap.value.has(id)
  }

  function isEdgeLive(id: string | null | undefined): boolean {
    if (!id) return false
    return edgeMap.value.has(id)
  }

  function isActionApplicable(action: MapAction, direction: 'undo' | 'redo'): boolean {
    if (action.type === 'moveNode') {
      const node = nodeMap.value.get(action.nodeId)
      if (!node || node.componentHash !== action.componentHash) return false
      return Math.abs(action.dx) > DISPLACEMENT_EPSILON || Math.abs(action.dy) > DISPLACEMENT_EPSILON
    }
    // focus 动作：目标状态若指向已删除的节点/边，则视为失效可跳过；清空焦点始终有效
    const targetNodeId = direction === 'undo' ? action.prevNodeId : action.nextNodeId
    const targetEdgeId = direction === 'undo' ? action.prevEdgeId : action.nextEdgeId
    if (targetNodeId && !isNodeLive(targetNodeId)) return false
    if (targetEdgeId && !isEdgeLive(targetEdgeId)) return false
    return targetNodeId !== focusedNodeId.value || targetEdgeId !== focusedEdgeId.value
  }

  const canUndo = computed(() => {
    for (let i = cursor.value; i >= 0; i--) {
      const action = stack.value[i]
      if (action && isActionApplicable(action, 'undo')) return true
    }
    return false
  })

  const canRedo = computed(() => {
    for (let i = cursor.value + 1; i < stack.value.length; i++) {
      const action = stack.value[i]
      if (action && isActionApplicable(action, 'redo')) return true
    }
    return false
  })

  function pushAction(action: MapAction): void {
    const nextStack = stack.value.slice(0, cursor.value + 1)
    nextStack.push(action)
    if (nextStack.length > MAX_STACK_LENGTH) {
      nextStack.splice(0, nextStack.length - MAX_STACK_LENGTH)
    }
    stack.value = nextStack
    cursor.value = nextStack.length - 1
  }

  function focusNode(nodeId: string | null): void {
    const targetNode = nodeId ? (nodeMap.value.get(nodeId) ?? null) : null
    const nextNodeId = targetNode ? targetNode.id : null
    const nextEdgeId = null

    if (focusedNodeId.value === nextNodeId && focusedEdgeId.value === nextEdgeId) return
    const prevNodeId = focusedNodeId.value
    const prevEdgeId = focusedEdgeId.value
    focusedNodeId.value = nextNodeId
    focusedEdgeId.value = nextEdgeId
    pushAction({
      type: 'focus',
      prevNodeId,
      nextNodeId,
      prevEdgeId,
      nextEdgeId
    })
  }

  function focusEdge(edgeId: string | null): void {
    const nextEdgeId = edgeId && isEdgeLive(edgeId) ? edgeId : null
    const nextNodeId = null
    if (focusedNodeId.value === nextNodeId && focusedEdgeId.value === nextEdgeId) return
    const prevNodeId = focusedNodeId.value
    const prevEdgeId = focusedEdgeId.value
    focusedNodeId.value = nextNodeId
    focusedEdgeId.value = nextEdgeId
    pushAction({
      type: 'focus',
      prevNodeId,
      nextNodeId,
      prevEdgeId,
      nextEdgeId
    })
  }

  function clearFocus(): void {
    if (focusedNodeId.value === null && focusedEdgeId.value === null) return
    focusNode(null)
  }

  function recordNodeMove(nodeId: string, dx: number, dy: number): void {
    if (Math.abs(dx) <= DISPLACEMENT_EPSILON && Math.abs(dy) <= DISPLACEMENT_EPSILON) return
    const node = nodeMap.value.get(nodeId)
    if (!node) return
    pushAction({
      type: 'moveNode',
      nodeId,
      dx,
      dy,
      componentHash: node.componentHash
    })
  }

  function applyFocusSafely(nodeId: string | null | undefined, edgeId: string | null | undefined): void {
    if (nodeId && isNodeLive(nodeId)) {
      focusedNodeId.value = nodeId
      focusedEdgeId.value = null
      return
    }
    if (edgeId && isEdgeLive(edgeId)) {
      focusedNodeId.value = null
      focusedEdgeId.value = edgeId
      return
    }
    focusedNodeId.value = null
    focusedEdgeId.value = null
  }

  function undo(): MapAction | null {
    while (cursor.value >= 0) {
      const action = stack.value[cursor.value]
      cursor.value -= 1
      if (!action) continue
      if (!isActionApplicable(action, 'undo')) continue

      if (action.type === 'focus') {
        applyFocusSafely(action.prevNodeId, action.prevEdgeId)
      }
      // moveNode 的偏移由 nodeOffsets 自动纯归约
      return action
    }
    return null
  }

  function redo(): MapAction | null {
    while (cursor.value + 1 < stack.value.length) {
      cursor.value += 1
      const action = stack.value[cursor.value]
      if (!action) continue
      if (!isActionApplicable(action, 'redo')) continue

      if (action.type === 'focus') {
        applyFocusSafely(action.nextNodeId, action.nextEdgeId)
      }
      return action
    }
    return null
  }

  /** 数据刷新后清理已消失的当前焦点与过期保存偏移（不污染操作栈）。 */
  function reconcileAfterRefresh(): void {
    if (focusedNodeId.value && !isNodeLive(focusedNodeId.value)) {
      focusedNodeId.value = null
    }
    if (focusedEdgeId.value && !isEdgeLive(focusedEdgeId.value)) {
      focusedEdgeId.value = null
    }
    if (sessionSavedOffsets.value.size > 0) {
      const nextSaved = new Map<string, SavedNodeOffset>()
      for (const [nodeId, saved] of sessionSavedOffsets.value.entries()) {
        const node = nodeMap.value.get(nodeId)
        if (node && node.componentHash === saved.componentHash) {
          nextSaved.set(nodeId, saved)
        }
      }
      if (nextSaved.size !== sessionSavedOffsets.value.size) {
        sessionSavedOffsets.value = nextSaved
      }
    }
  }

  /** 将当前净偏移保存到 App 会话内存，并清空未保存移动栈。 */
  function saveLayoutChanges(): void {
    const nextSaved = new Map<string, SavedNodeOffset>()
    for (const [nodeId, off] of nodeOffsets.value.entries()) {
      if (Math.abs(off.dx) <= DISPLACEMENT_EPSILON && Math.abs(off.dy) <= DISPLACEMENT_EPSILON) continue
      const node = nodeMap.value.get(nodeId)
      if (!node) continue
      nextSaved.set(nodeId, {
        dx: off.dx,
        dy: off.dy,
        componentHash: node.componentHash
      })
    }
    sessionSavedOffsets.value = nextSaved
    stack.value = []
    cursor.value = -1
  }

  /** 丢弃当前未保存的节点移动（保留上次会话内已保存的排布）。 */
  function discardLayoutChanges(): void {
    stack.value = []
    cursor.value = -1
  }

  function reset(): void {
    stack.value = []
    cursor.value = -1
    focusedNodeId.value = null
    focusedEdgeId.value = null
  }

  return {
    focusedNodeId,
    focusedEdgeId,
    nodeOffsets,
    hasLayoutChanges,
    canUndo,
    canRedo,
    focusNode,
    focusEdge,
    clearFocus,
    recordNodeMove,
    undo,
    redo,
    reconcileAfterRefresh,
    saveLayoutChanges,
    discardLayoutChanges,
    reset
  }
}
