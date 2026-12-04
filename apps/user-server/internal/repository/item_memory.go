package repository

import (
	"errors"
	"sync"
)

var ErrNotFound = errors.New("item not found")

type Item struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type ItemMemory struct {
	mu    sync.RWMutex
	items map[string]Item
}

func NewItemMemory() *ItemMemory { return &ItemMemory{items: make(map[string]Item)} }

func (r *ItemMemory) List() []Item {
	r.mu.RLock()
	defer r.mu.RUnlock()
	items := make([]Item, 0, len(r.items))
	for _, item := range r.items {
		items = append(items, item)
	}
	return items
}

func (r *ItemMemory) Get(id string) (Item, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	item, ok := r.items[id]
	if !ok {
		return Item{}, ErrNotFound
	}
	return item, nil
}

func (r *ItemMemory) Save(item Item) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.items[item.ID] = item
}

func (r *ItemMemory) Delete(id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.items[id]; !ok {
		return ErrNotFound
	}
	delete(r.items, id)
	return nil
}
