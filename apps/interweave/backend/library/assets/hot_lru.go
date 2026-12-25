package assets

import (
	"container/list"
	"sync"
)

const defaultHotCacheMaxEntries = 16384

type hotLRUItem[K comparable, V any] struct {
	key K
	val V
}

// hotLRU 是线程安全的有界 LRU 内存热缓存：
// 达到容量上限时仅淘汰最久未访问的 20% 条目，避免全量清空导致热路径 SQLite 回源尖峰。
type hotLRU[K comparable, V any] struct {
	mu         sync.Mutex
	maxEntries int
	entries    map[K]*list.Element
	order      *list.List
}

func newHotLRU[K comparable, V any](maxEntries int) *hotLRU[K, V] {
	if maxEntries <= 0 {
		maxEntries = defaultHotCacheMaxEntries
	}
	return &hotLRU[K, V]{
		maxEntries: maxEntries,
		entries:    make(map[K]*list.Element),
		order:      list.New(),
	}
}

func (c *hotLRU[K, V]) Get(key K) (V, bool) {
	c.mu.Lock()
	elem, ok := c.entries[key]
	if !ok {
		c.mu.Unlock()
		var zero V
		return zero, false
	}
	c.order.MoveToBack(elem)
	val := elem.Value.(*hotLRUItem[K, V]).val
	c.mu.Unlock()
	return val, true
}

func (c *hotLRU[K, V]) Set(key K, val V) {
	c.mu.Lock()
	if elem, ok := c.entries[key]; ok {
		elem.Value.(*hotLRUItem[K, V]).val = val
		c.order.MoveToBack(elem)
		c.mu.Unlock()
		return
	}
	if len(c.entries) >= c.maxEntries {
		evictCount := max(1, c.maxEntries/5)
		for i := 0; i < evictCount; i++ {
			front := c.order.Front()
			if front == nil {
				break
			}
			item := front.Value.(*hotLRUItem[K, V])
			c.order.Remove(front)
			delete(c.entries, item.key)
		}
	}
	elem := c.order.PushBack(&hotLRUItem[K, V]{key: key, val: val})
	c.entries[key] = elem
	c.mu.Unlock()
}

func (c *hotLRU[K, V]) Delete(key K) {
	c.mu.Lock()
	if elem, ok := c.entries[key]; ok {
		c.order.Remove(elem)
		delete(c.entries, key)
	}
	c.mu.Unlock()
}

func (c *hotLRU[K, V]) DeleteFunc(match func(K) bool) {
	c.mu.Lock()
	for k, elem := range c.entries {
		if match(k) {
			c.order.Remove(elem)
			delete(c.entries, k)
		}
	}
	c.mu.Unlock()
}

func (c *hotLRU[K, V]) Clear() {
	c.mu.Lock()
	c.entries = make(map[K]*list.Element)
	c.order.Init()
	c.mu.Unlock()
}

func (c *hotLRU[K, V]) Len() int {
	c.mu.Lock()
	n := len(c.entries)
	c.mu.Unlock()
	return n
}
