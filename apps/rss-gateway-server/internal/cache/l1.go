package cache

import (
	"container/list"
	"sync"
	"time"
)

// Item is an immutable cached response payload paired with its strong ETag.
type Item struct {
	Payload []byte
	ETag    string
}

type l1Entry struct {
	key       string
	item      Item
	size      int64
	expiresAt time.Time
}

// L1Cache is a bounded in-memory TTL + LRU cache returning read-only payload slices.
type L1Cache struct {
	mu         sync.Mutex
	ttl        time.Duration
	maxEntries int
	maxBytes   int64
	curBytes   int64
	items      map[string]*list.Element
	order      *list.List // front = most recently used
	now        func() time.Time
}

func NewL1(ttl time.Duration, maxEntries int, maxBytes int64) *L1Cache {
	if ttl <= 0 {
		ttl = 45 * time.Second
	}
	if maxEntries <= 0 {
		maxEntries = 256
	}
	if maxBytes <= 0 {
		maxBytes = 32 << 20
	}
	return &L1Cache{
		ttl:        ttl,
		maxEntries: maxEntries,
		maxBytes:   maxBytes,
		items:      make(map[string]*list.Element),
		order:      list.New(),
		now:        time.Now,
	}
}

func (c *L1Cache) Get(key string) (Item, time.Duration, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	elem, ok := c.items[key]
	if !ok {
		return Item{}, 0, false
	}
	entry := elem.Value.(*l1Entry)
	now := c.now()
	if !now.Before(entry.expiresAt) {
		c.removeElement(elem)
		return Item{}, 0, false
	}
	remaining := entry.expiresAt.Sub(now)
	if remaining < 0 {
		remaining = 0
	}
	c.order.MoveToFront(elem)
	return entry.item, remaining, true
}

func (c *L1Cache) Set(key string, item Item) {
	size := int64(len(item.Payload))
	if size <= 0 || size > c.maxBytes {
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	if elem, ok := c.items[key]; ok {
		c.removeElement(elem)
	}

	entry := &l1Entry{
		key:       key,
		item:      item,
		size:      size,
		expiresAt: c.now().Add(c.ttl),
	}
	elem := c.order.PushFront(entry)
	c.items[key] = elem
	c.curBytes += size

	for len(c.items) > c.maxEntries || c.curBytes > c.maxBytes {
		tail := c.order.Back()
		if tail == nil {
			break
		}
		c.removeElement(tail)
	}
}

func (c *L1Cache) Delete(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if elem, ok := c.items[key]; ok {
		c.removeElement(elem)
	}
}

func (c *L1Cache) Stats() (entries int, bytes int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.items), c.curBytes
}

func (c *L1Cache) removeElement(elem *list.Element) {
	entry := elem.Value.(*l1Entry)
	delete(c.items, entry.key)
	c.order.Remove(elem)
	c.curBytes -= entry.size
}
