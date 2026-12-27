package maplayout

import "math"

type aabb struct {
	minX, minY, maxX, maxY float64
}

func makeAABB(cx, cy, radius float64) aabb {
	return aabb{minX: cx - radius, minY: cy - radius, maxX: cx + radius, maxY: cy + radius}
}

func unionAABB(a, b aabb) aabb {
	return aabb{
		minX: math.Min(a.minX, b.minX),
		minY: math.Min(a.minY, b.minY),
		maxX: math.Max(a.maxX, b.maxX),
		maxY: math.Max(a.maxY, b.maxY),
	}
}

func perimeterAABB(a aabb) float64 {
	return 2 * ((a.maxX - a.minX) + (a.maxY - a.minY))
}

func aabbDistanceSq(a aabb, x, y float64) float64 {
	dx := 0.0
	if x < a.minX {
		dx = a.minX - x
	} else if x > a.maxX {
		dx = x - a.maxX
	}
	dy := 0.0
	if y < a.minY {
		dy = a.minY - y
	} else if y > a.maxY {
		dy = y - a.maxY
	}
	return dx*dx + dy*dy
}

type bvhNode struct {
	box                 aabb
	parent, left, right int
	item                int
	height              int
}

// circleBVH 是只增不删的动态 AABB 树，用于大包围圆与普通圆统一的空间剪枝。
type circleBVH struct {
	nodes []bvhNode
	root  int
}

func newCircleBVH(capacity int) *circleBVH {
	if capacity < 0 {
		capacity = 0
	}
	return &circleBVH{nodes: make([]bvhNode, 0, capacity), root: -1}
}

func (t *circleBVH) allocNode() int {
	t.nodes = append(t.nodes, bvhNode{parent: -1, left: -1, right: -1, item: -1})
	return len(t.nodes) - 1
}

func (t *circleBVH) isLeaf(idx int) bool {
	return t.nodes[idx].left == -1
}

func (t *circleBVH) insert(cx, cy, radius float64, item int) {
	leaf := t.allocNode()
	t.nodes[leaf].box = makeAABB(cx, cy, radius)
	t.nodes[leaf].item = item
	t.nodes[leaf].height = 0
	if t.root == -1 {
		t.root = leaf
		return
	}

	index := t.root
	for !t.isLeaf(index) {
		left, right := t.nodes[index].left, t.nodes[index].right
		area := perimeterAABB(t.nodes[index].box)
		combined := perimeterAABB(unionAABB(t.nodes[index].box, t.nodes[leaf].box))
		cost := 2 * combined
		inherit := 2 * (combined - area)

		costLeft := perimeterAABB(unionAABB(t.nodes[left].box, t.nodes[leaf].box)) + inherit
		if !t.isLeaf(left) {
			costLeft -= perimeterAABB(t.nodes[left].box)
		}
		costRight := perimeterAABB(unionAABB(t.nodes[right].box, t.nodes[leaf].box)) + inherit
		if !t.isLeaf(right) {
			costRight -= perimeterAABB(t.nodes[right].box)
		}
		if cost < costLeft && cost < costRight {
			break
		}
		if costLeft < costRight {
			index = left
		} else {
			index = right
		}
	}

	sibling := index
	oldParent := t.nodes[sibling].parent
	parent := t.allocNode()
	t.nodes[parent].box = unionAABB(t.nodes[sibling].box, t.nodes[leaf].box)
	t.nodes[parent].parent = oldParent
	t.nodes[parent].left = sibling
	t.nodes[parent].right = leaf
	t.nodes[parent].height = t.nodes[sibling].height + 1
	t.nodes[sibling].parent = parent
	t.nodes[leaf].parent = parent

	if oldParent == -1 {
		t.root = parent
	} else if t.nodes[oldParent].left == sibling {
		t.nodes[oldParent].left = parent
	} else {
		t.nodes[oldParent].right = parent
	}

	for cursor := oldParent; cursor != -1; cursor = t.nodes[cursor].parent {
		left, right := t.nodes[cursor].left, t.nodes[cursor].right
		t.nodes[cursor].box = unionAABB(t.nodes[left].box, t.nodes[right].box)
		lh, rh := t.nodes[left].height, t.nodes[right].height
		if lh > rh {
			t.nodes[cursor].height = lh + 1
		} else {
			t.nodes[cursor].height = rh + 1
		}
	}
}

// query 返回 true 表示某个 visit 返回 true（提前停止）；返回 false 表示遍历完毕无提前停止。
func (t *circleBVH) query(px, py, radius float64, visit func(item int) bool) bool {
	if t.root == -1 {
		return false
	}
	return t.queryNode(t.root, px, py, radius*radius, visit)
}

func (t *circleBVH) queryNode(idx int, px, py, radiusSq float64, visit func(item int) bool) bool {
	node := &t.nodes[idx]
	if aabbDistanceSq(node.box, px, py) > radiusSq {
		return false
	}
	if node.left == -1 {
		return visit(node.item)
	}
	if t.queryNode(node.left, px, py, radiusSq, visit) {
		return true
	}
	return t.queryNode(node.right, px, py, radiusSq, visit)
}
