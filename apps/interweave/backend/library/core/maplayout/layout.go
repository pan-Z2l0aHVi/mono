// Package maplayout 提供纯内存的标签图谱布局计算与拓扑哈希缓存。
// 仅供桌面 UI 路径调用，不持久化任何画布坐标，也不暴露给纯语义领域/MCP 层。
package maplayout

import (
	"context"
	"encoding/binary"
	"fmt"
	"hash/fnv"
	"math"
	"sort"
	"sync"
)

// NodeInput 是布局计算所需的最小节点输入。
type NodeInput struct {
	TagID         string
	ResourceCount int
}

// EdgeInput 是布局计算所需的最小共现边输入。
type EdgeInput struct {
	SourceTagID string
	TargetTagID string
	Weight      int
}

// NodeLayout 是单个标签节点在固定物理世界坐标系中的布局结果。
type NodeLayout struct {
	X             float64
	Y             float64
	Degree        int
	ComponentID   int
	ComponentHash string
	Isolated      bool
}

// Bounds 是当前布局所有节点的包围盒（世界坐标单位）。
type Bounds struct {
	MinX float64
	MaxX float64
	MinY float64
	MaxY float64
}

// Result 是一次确定性布局计算的完整输出。
type Result struct {
	Nodes        map[string]NodeLayout
	Bounds       Bounds
	TopologyHash string
}

// TopologyHash 对有序的节点集合与共现边集合计算 64 位 FNV-1a 哈希，
// 用作布局缓存键。仅依赖拓扑（tag_id、edge 端点与权重），不受颜色/标题/未标记数影响。
func TopologyHash(nodes []NodeInput, edges []EdgeInput) string {
	sortedNodes := make([]string, len(nodes))
	for i, n := range nodes {
		sortedNodes[i] = n.TagID
	}
	sort.Strings(sortedNodes)

	type canonEdge struct {
		a, b   string
		weight int
	}
	sortedEdges := make([]canonEdge, 0, len(edges))
	for _, e := range edges {
		a, b := e.SourceTagID, e.TargetTagID
		if a == b {
			continue
		}
		if a > b {
			a, b = b, a
		}
		sortedEdges = append(sortedEdges, canonEdge{a: a, b: b, weight: e.Weight})
	}
	sort.Slice(sortedEdges, func(i, j int) bool {
		if sortedEdges[i].a != sortedEdges[j].a {
			return sortedEdges[i].a < sortedEdges[j].a
		}
		if sortedEdges[i].b != sortedEdges[j].b {
			return sortedEdges[i].b < sortedEdges[j].b
		}
		return sortedEdges[i].weight < sortedEdges[j].weight
	})

	h := fnv.New64a()
	var buf [8]byte
	for _, id := range sortedNodes {
		_, _ = h.Write([]byte{'N'})
		_, _ = h.Write([]byte(id))
		_, _ = h.Write([]byte{0})
	}
	for _, e := range sortedEdges {
		_, _ = h.Write([]byte{'E'})
		_, _ = h.Write([]byte(e.a))
		_, _ = h.Write([]byte{0})
		_, _ = h.Write([]byte(e.b))
		_, _ = h.Write([]byte{0})
		binary.LittleEndian.PutUint64(buf[:], uint64(e.weight))
		_, _ = h.Write(buf[:])
	}
	return fmt.Sprintf("%016x", h.Sum64())
}

// inflight 表示同一拓扑哈希正在进行的共享布局任务。
type inflight struct {
	done chan struct{}
	res  *Result
	err  error
}

// Cache 按内存拓扑哈希缓存布局结果，并对同哈希并发请求做合并。
type Cache struct {
	mu       sync.Mutex
	lastHash string
	lastRes  *Result
	running  map[string]*inflight
}

// NewCache 创建一个新的布局缓存实例。
func NewCache() *Cache {
	return &Cache{
		running: make(map[string]*inflight),
	}
}

// Compute 返回与输入拓扑对应的确定性布局结果；同哈希命中缓存直接返回，
// 并发到达的同哈希请求共享单次计算，并响应调用方 ctx.Done()。
func (c *Cache) Compute(ctx context.Context, nodes []NodeInput, edges []EdgeInput) (*Result, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	hash := TopologyHash(nodes, edges)

	c.mu.Lock()
	if c.lastRes != nil && c.lastHash == hash {
		res := c.lastRes
		c.mu.Unlock()
		return res, nil
	}
	if call, ok := c.running[hash]; ok {
		c.mu.Unlock()
		select {
		case <-call.done:
			return call.res, call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &inflight{done: make(chan struct{})}
	c.running[hash] = call
	c.mu.Unlock()

	res, err := Compute(ctx, nodes, edges)

	c.mu.Lock()
	call.res = res
	call.err = err
	close(call.done)
	delete(c.running, hash)
	if err == nil && res != nil {
		c.lastHash = hash
		c.lastRes = res
	}
	c.mu.Unlock()

	return res, err
}

// Compute 执行确定性分量间并发 Fruchterman-Reingold + 确定性紧致打包 + 外圈孤立星环布局。
// 所有坐标均为固定物理尺度的世界坐标，不做随规模变化的归一化拉伸。
func Compute(ctx context.Context, nodes []NodeInput, edges []EdgeInput) (*Result, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	hash := TopologyHash(nodes, edges)
	out := &Result{
		Nodes:        make(map[string]NodeLayout, len(nodes)),
		TopologyHash: hash,
	}
	if len(nodes) == 0 {
		return out, nil
	}

	// 1. 按 TagID 稳定排序建立索引。
	sortedNodes := make([]NodeInput, len(nodes))
	copy(sortedNodes, nodes)
	sort.Slice(sortedNodes, func(i, j int) bool {
		return sortedNodes[i].TagID < sortedNodes[j].TagID
	})
	idxByID := make(map[string]int, len(sortedNodes))
	for i, n := range sortedNodes {
		idxByID[n.TagID] = i
	}

	// 2. 过滤合法边并统计度 + Union-Find。
	parent := make([]int, len(sortedNodes))
	for i := range parent {
		parent[i] = i
	}
	var find func(int) int
	find = func(x int) int {
		for parent[x] != x {
			parent[x] = parent[parent[x]]
			x = parent[x]
		}
		return x
	}
	union := func(a, b int) {
		ra, rb := find(a), find(b)
		if ra != rb {
			if ra < rb {
				parent[rb] = ra
			} else {
				parent[ra] = rb
			}
		}
	}

	degree := make([]int, len(sortedNodes))
	validEdges := make([]idxEdge, 0, len(edges))
	for _, e := range edges {
		u, okU := idxByID[e.SourceTagID]
		v, okV := idxByID[e.TargetTagID]
		if !okU || !okV || u == v {
			continue
		}
		if u > v {
			u, v = v, u
		}
		degree[u]++
		degree[v]++
		union(u, v)
		validEdges = append(validEdges, idxEdge{u: u, v: v, weight: max(1, e.Weight)})
	}

	// 3. 分离连通分量与孤立节点。
	compNodesMap := make(map[int][]int)
	isolatedIdx := make([]int, 0)
	for i := range sortedNodes {
		if degree[i] == 0 {
			isolatedIdx = append(isolatedIdx, i)
			continue
		}
		r := find(i)
		compNodesMap[r] = append(compNodesMap[r], i)
	}

	compEdgesMap := make(map[int][]idxEdge)
	for _, e := range validEdges {
		r := find(e.u)
		compEdgesMap[r] = append(compEdgesMap[r], e)
	}

	type component struct {
		minID      string
		nodes      []int
		edges      []idxEdge
		hash       string
		localX     []float64
		localY     []float64
		radius     float64
		centerX    float64
		centerY    float64
		compNumber int
	}

	comps := make([]*component, 0, len(compNodesMap))
	for r, cNodes := range compNodesMap {
		sort.Ints(cNodes)
		cEdges := compEdgesMap[r]
		sort.Slice(cEdges, func(i, j int) bool {
			if cEdges[i].u != cEdges[j].u {
				return cEdges[i].u < cEdges[j].u
			}
			return cEdges[i].v < cEdges[j].v
		})
		// 计算分量拓扑签名（固定顺序节点 + 边）。
		ch := fnv.New64a()
		var buf [8]byte
		for _, ni := range cNodes {
			_, _ = ch.Write([]byte(sortedNodes[ni].TagID))
			_, _ = ch.Write([]byte{0})
		}
		for _, e := range cEdges {
			_, _ = ch.Write([]byte(sortedNodes[e.u].TagID))
			_, _ = ch.Write([]byte{0})
			_, _ = ch.Write([]byte(sortedNodes[e.v].TagID))
			_, _ = ch.Write([]byte{0})
			binary.LittleEndian.PutUint64(buf[:], uint64(e.weight))
			_, _ = ch.Write(buf[:])
		}
		comps = append(comps, &component{
			minID: sortedNodes[cNodes[0]].TagID,
			nodes: cNodes,
			edges: cEdges,
			hash:  fmt.Sprintf("%016x", ch.Sum64()),
		})
	}

	// 按分量大小降序、minID 升序稳定排序（大分量居中）。
	sort.Slice(comps, func(i, j int) bool {
		if len(comps[i].nodes) != len(comps[j].nodes) {
			return len(comps[i].nodes) > len(comps[j].nodes)
		}
		return comps[i].minID < comps[j].minID
	})
	for i, c := range comps {
		c.compNumber = i + 1
	}

	// 4. 分量间粗粒度并发执行单线程确定性 FR 布局。
	var wg sync.WaitGroup
	errCh := make(chan error, len(comps))
	for _, comp := range comps {
		wg.Add(1)
		go func(c *component) {
			defer wg.Done()
			lx, ly, rad, err := layoutComponentFR(ctx, c.nodes, c.edges)
			if err != nil {
				errCh <- err
				return
			}
			c.localX = lx
			c.localY = ly
			c.radius = rad
		}(comp)
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		if err != nil {
			return nil, err
		}
	}

	// 5. 确定性紧致分量打包（按圆盘黄金角螺旋寻位，固定物理世界尺度）。
	const componentGap = 110.0
	placed := make([]placedDisc, 0, len(comps))
	mainMaxRadius := 0.0
	for i, c := range comps {
		if i == 0 {
			c.centerX, c.centerY = 0, 0
		} else {
			cx, cy := packDiscSpiral(c.radius, placed, componentGap)
			c.centerX, c.centerY = cx, cy
		}
		placed = append(placed, placedDisc{x: c.centerX, y: c.centerY, r: c.radius})
		dist := math.Hypot(c.centerX, c.centerY) + c.radius
		if dist > mainMaxRadius {
			mainMaxRadius = dist
		}
	}

	// 写入连通分量节点坐标。
	for _, c := range comps {
		for localIdx, globalIdx := range c.nodes {
			id := sortedNodes[globalIdx].TagID
			out.Nodes[id] = NodeLayout{
				X:             c.centerX + c.localX[localIdx],
				Y:             c.centerY + c.localY[localIdx],
				Degree:        degree[globalIdx],
				ComponentID:   c.compNumber,
				ComponentHash: c.hash,
				Isolated:      false,
			}
		}
	}

	// 6. 孤立标签排布在外圈柔和星环（0 边时按节点数与弧长设定最小基准半径）。
	if len(isolatedIdx) > 0 {
		const minArcPerIsolated = 96.0
		const ringMargin = 130.0
		minRingRadius := 140.0
		if len(isolatedIdx) == 1 && len(comps) == 0 {
			// 单孤立标签直接放原点。
			id := sortedNodes[isolatedIdx[0]].TagID
			out.Nodes[id] = NodeLayout{
				X:             0,
				Y:             0,
				Degree:        0,
				ComponentID:   0,
				ComponentHash: "iso:" + id,
				Isolated:      true,
			}
		} else {
			arcRadius := (float64(len(isolatedIdx)) * minArcPerIsolated) / (2 * math.Pi)
			ringRadius := math.Max(minRingRadius, arcRadius)
			if len(comps) > 0 {
				ringRadius = math.Max(ringRadius, mainMaxRadius+ringMargin)
			}
			// 孤立节点超过 48 个时分双环排布避免单环过宽。
			step := (2 * math.Pi) / float64(len(isolatedIdx))
			for i, globalIdx := range isolatedIdx {
				angle := -math.Pi/2 + float64(i)*step
				r := ringRadius
				if len(isolatedIdx) > 48 && i%2 == 1 {
					r += 84.0
				}
				id := sortedNodes[globalIdx].TagID
				out.Nodes[id] = NodeLayout{
					X:             r * math.Cos(angle),
					Y:             r * math.Sin(angle),
					Degree:        0,
					ComponentID:   0,
					ComponentHash: "iso:" + id,
					Isolated:      true,
				}
			}
		}
	}

	// 7. 计算包围盒。
	first := true
	for _, n := range out.Nodes {
		if first {
			out.Bounds = Bounds{MinX: n.X, MaxX: n.X, MinY: n.Y, MaxY: n.Y}
			first = false
			continue
		}
		if n.X < out.Bounds.MinX {
			out.Bounds.MinX = n.X
		}
		if n.X > out.Bounds.MaxX {
			out.Bounds.MaxX = n.X
		}
		if n.Y < out.Bounds.MinY {
			out.Bounds.MinY = n.Y
		}
		if n.Y > out.Bounds.MaxY {
			out.Bounds.MaxY = n.Y
		}
	}

	return out, nil
}

// layoutComponentFR 在固定物理世界尺度下对单个连通分量执行确定性朴素 Fruchterman-Reingold。
type idxEdge struct {
	u, v   int
	weight int
}

type placedDisc struct {
	x, y, r float64
}

func layoutComponentFR(ctx context.Context, globalNodes []int, globalEdges []idxEdge) ([]float64, []float64, float64, error) {
	n := len(globalNodes)
	x := make([]float64, n)
	y := make([]float64, n)
	if n == 0 {
		return x, y, 0, nil
	}
	if n == 1 {
		return x, y, 60, nil
	}
	if n == 2 {
		x[0], y[0] = -75, 0
		x[1], y[1] = 75, 0
		return x, y, 120, nil
	}

	localIndex := make(map[int]int, n)
	for i, gIdx := range globalNodes {
		localIndex[gIdx] = i
	}
	type localEdge struct {
		u, v   int
		weight float64
	}
	edges := make([]localEdge, 0, len(globalEdges))
	for _, e := range globalEdges {
		u, okU := localIndex[e.u]
		v, okV := localIndex[e.v]
		if okU && okV && u != v {
			edges = append(edges, localEdge{u: u, v: v, weight: 1 + math.Log1p(float64(e.weight))*0.45})
		}
	}

	// 固定物理理想边长，使不同规模分量保持一致视觉密度。
	const k = 128.0
	kSq := k * k

	// 确定性初始圆环布局（半径与节点数平方根成正比）。
	initR := math.Max(90.0, k*math.Sqrt(float64(n))*0.55)
	for i := 0; i < n; i++ {
		angle := -math.Pi/2 + (2*math.Pi*float64(i))/float64(n)
		x[i] = initR * math.Cos(angle)
		y[i] = initR * math.Sin(angle)
	}

	// 根据节点规模自适应迭代上限：常规 <= 300 跑 120 轮；极端单分量 > 1000 收紧至 35 轮。
	iterations := 120
	switch {
	case n > 1000:
		iterations = 35
	case n > 500:
		iterations = 60
	case n > 200:
		iterations = 90
	}

	dx := make([]float64, n)
	dy := make([]float64, n)
	temp := initR * 0.45
	cooling := temp / float64(iterations+1)
	const gravity = 0.04

	for iter := 0; iter < iterations; iter++ {
		if iter%8 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, nil, 0, err
			}
		}
		for i := 0; i < n; i++ {
			dx[i] = 0
			dy[i] = 0
		}

		// 节点间斥力。
		for i := 0; i < n; i++ {
			xi, yi := x[i], y[i]
			for j := i + 1; j < n; j++ {
				vx := xi - x[j]
				vy := yi - y[j]
				distSq := vx*vx + vy*vy
				if distSq < 0.01 {
					vx = 0.1 * float64((i%3)-1)
					vy = 0.1 * float64((j%3)-1)
					if vx == 0 && vy == 0 {
						vx = 0.1
					}
					distSq = vx*vx + vy*vy
				}
				dist := math.Sqrt(distSq)
				force := kSq / dist
				fx := (vx / dist) * force
				fy := (vy / dist) * force
				dx[i] += fx
				dy[i] += fy
				dx[j] -= fx
				dy[j] -= fy
			}
		}

		// 边引力。
		for _, e := range edges {
			vx := x[e.u] - x[e.v]
			vy := y[e.u] - y[e.v]
			dist := math.Hypot(vx, vy)
			if dist < 0.01 {
				continue
			}
			force := (dist * dist / k) * e.weight
			fx := (vx / dist) * force
			fy := (vy / dist) * force
			dx[e.u] -= fx
			dy[e.u] -= fy
			dx[e.v] += fx
			dy[e.v] += fy
		}

		// 弱向心引力 + 温度限幅更新。
		for i := 0; i < n; i++ {
			dx[i] -= x[i] * gravity
			dy[i] -= y[i] * gravity
			disp := math.Hypot(dx[i], dy[i])
			if disp > 0 {
				step := math.Min(disp, temp)
				x[i] += (dx[i] / disp) * step
				y[i] += (dy[i] / disp) * step
			}
		}
		temp = math.Max(1.0, temp-cooling)
	}

	// 将分量质心归零并计算包络半径。
	var sumX, sumY float64
	for i := 0; i < n; i++ {
		sumX += x[i]
		sumY += y[i]
	}
	cx := sumX / float64(n)
	cy := sumY / float64(n)
	maxDist := 0.0
	for i := 0; i < n; i++ {
		x[i] -= cx
		y[i] -= cy
		if d := math.Hypot(x[i], y[i]); d > maxDist {
			maxDist = d
		}
	}
	return x, y, maxDist + 64.0, nil
}

func packDiscSpiral(radius float64, placed []placedDisc, gap float64) (float64, float64) {
	const goldenAngle = 2.39996322972865332 // pi * (3 - sqrt(5))
	stepR := 28.0
	for k := 1; k < 20000; k++ {
		r := stepR * math.Sqrt(float64(k))
		angle := float64(k) * goldenAngle
		cx := r * math.Cos(angle)
		cy := r * math.Sin(angle)
		ok := true
		for _, p := range placed {
			minDist := radius + p.r + gap
			if math.Hypot(cx-p.x, cy-p.y) < minDist {
				ok = false
				break
			}
		}
		if ok {
			return cx, cy
		}
	}
	return 0, 0
}
