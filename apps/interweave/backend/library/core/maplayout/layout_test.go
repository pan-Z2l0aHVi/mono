package maplayout

import (
	"context"
	"fmt"
	"math"
	"sync"
	"testing"
)

func TestComputeEmptyAndIsolated(t *testing.T) {
	res, err := Compute(context.Background(), nil, nil)
	if err != nil {
		t.Fatalf("empty compute failed: %v", err)
	}
	if len(res.Nodes) != 0 {
		t.Fatalf("expected 0 nodes, got %d", len(res.Nodes))
	}

	// 0 边、多孤立标签：不应重叠在原点。
	isoNodes := []NodeInput{
		{TagID: "t3", ResourceCount: 1},
		{TagID: "t1", ResourceCount: 4},
		{TagID: "t2", ResourceCount: 2},
		{TagID: "t4", ResourceCount: 1},
	}
	resIso, err := Compute(context.Background(), isoNodes, nil)
	if err != nil {
		t.Fatalf("isolated compute failed: %v", err)
	}
	for _, n := range isoNodes {
		pos, ok := resIso.Nodes[n.TagID]
		if !ok || !pos.Isolated || pos.Degree != 0 {
			t.Fatalf("unexpected isolated node layout for %s: %+v", n.TagID, pos)
		}
		if math.Hypot(pos.X, pos.Y) < 100 {
			t.Fatalf("isolated node %s too close to origin: (%v, %v)", n.TagID, pos.X, pos.Y)
		}
	}
}

func TestComputeDeterministicAndMultiComponent(t *testing.T) {
	nodes := []NodeInput{
		{TagID: "a1", ResourceCount: 5},
		{TagID: "a2", ResourceCount: 3},
		{TagID: "a3", ResourceCount: 2},
		{TagID: "b1", ResourceCount: 4},
		{TagID: "b2", ResourceCount: 2},
		{TagID: "iso1", ResourceCount: 1},
	}
	edges := []EdgeInput{
		{SourceTagID: "a1", TargetTagID: "a2", Weight: 3},
		{SourceTagID: "a2", TargetTagID: "a3", Weight: 1},
		{SourceTagID: "b1", TargetTagID: "b2", Weight: 2},
	}

	r1, err := Compute(context.Background(), nodes, edges)
	if err != nil {
		t.Fatalf("compute r1 failed: %v", err)
	}
	// 打乱输入顺序，哈希与坐标必须完全一致。
	shuffledNodes := []NodeInput{nodes[5], nodes[3], nodes[1], nodes[4], nodes[0], nodes[2]}
	shuffledEdges := []EdgeInput{
		{SourceTagID: "b2", TargetTagID: "b1", Weight: 2},
		{SourceTagID: "a3", TargetTagID: "a2", Weight: 1},
		{SourceTagID: "a2", TargetTagID: "a1", Weight: 3},
	}
	r2, err := Compute(context.Background(), shuffledNodes, shuffledEdges)
	if err != nil {
		t.Fatalf("compute r2 failed: %v", err)
	}
	if r1.TopologyHash != r2.TopologyHash {
		t.Fatalf("topology hash mismatch: %s vs %s", r1.TopologyHash, r2.TopologyHash)
	}
	for id, n1 := range r1.Nodes {
		n2 := r2.Nodes[id]
		if n1 != n2 {
			t.Fatalf("non-deterministic layout for %s: %+v vs %+v", id, n1, n2)
		}
	}
	if r1.Nodes["a1"].ComponentID == r1.Nodes["b1"].ComponentID {
		t.Fatalf("expected distinct component IDs for a and b")
	}
	if !r1.Nodes["iso1"].Isolated {
		t.Fatalf("expected iso1 to be isolated")
	}
}

func TestCacheConcurrentAccess(t *testing.T) {
	cache := NewCache()
	nodes := make([]NodeInput, 40)
	edges := make([]EdgeInput, 0, 40)
	for i := range nodes {
		nodes[i] = NodeInput{TagID: fmt.Sprintf("tag-%02d", i), ResourceCount: i + 1}
		if i > 0 && i%10 != 0 {
			edges = append(edges, EdgeInput{
				SourceTagID: fmt.Sprintf("tag-%02d", i-1),
				TargetTagID: fmt.Sprintf("tag-%02d", i),
				Weight:      (i % 4) + 1,
			})
		}
	}

	var wg sync.WaitGroup
	results := make([]*Result, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			res, err := cache.Compute(context.Background(), nodes, edges)
			if err != nil {
				t.Errorf("concurrent compute failed: %v", err)
				return
			}
			results[idx] = res
		}(i)
	}
	wg.Wait()

	for i := 1; i < len(results); i++ {
		if results[i] != results[0] {
			t.Fatalf("expected shared cached pointer for identical topology hash")
		}
	}
}
