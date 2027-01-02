package core

import (
	"context"
	"sync"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// ResourceDeletedHookEvent 描述资源在事务提交后已删除的生命周期事件（仅在命中扩展作用域时触发）。
type ResourceDeletedHookEvent struct {
	ResourceID string
	SourceIDs  []string
	Scopes     []storage.ExtensionResourceScopeModel
}

// SourceChangedHookEvent 描述来源在事务提交后被替换或移除的生命周期事件（仅在命中扩展作用域时触发）。
type SourceChangedHookEvent struct {
	Action     string // "replaced" | "removed"
	ResourceID string
	SourceID   string
	Scopes     []storage.ExtensionResourceScopeModel
}

// LifecycleHooks 聚合扩展等消费者订阅的事务提交后生命周期回调。
type LifecycleHooks struct {
	OnResourceDeleted func(context.Context, ResourceDeletedHookEvent)
	OnSourceChanged   func(context.Context, SourceChangedHookEvent)
}

// RegisterLifecycleHooks 线程安全地注册生命周期回调，并返回幂等的注销函数。
func (s *Library) RegisterLifecycleHooks(h LifecycleHooks) func() {
	s.hooksMu.Lock()
	s.nextHookID++
	id := s.nextHookID
	if s.lifecycleHooks == nil {
		s.lifecycleHooks = make(map[uint64]LifecycleHooks)
	}
	s.lifecycleHooks[id] = h
	s.hooksMu.Unlock()

	var once sync.Once
	return func() {
		once.Do(func() {
			s.hooksMu.Lock()
			delete(s.lifecycleHooks, id)
			s.hooksMu.Unlock()
		})
	}
}

func (s *Library) snapshotLifecycleHooks() []LifecycleHooks {
	s.hooksMu.RLock()
	defer s.hooksMu.RUnlock()
	if len(s.lifecycleHooks) == 0 {
		return nil
	}
	out := make([]LifecycleHooks, 0, len(s.lifecycleHooks))
	for _, h := range s.lifecycleHooks {
		out = append(out, h)
	}
	return out
}

func (s *Library) emitResourceDeleted(ctx context.Context, ev ResourceDeletedHookEvent) {
	hooks := s.snapshotLifecycleHooks()
	for _, h := range hooks {
		if h.OnResourceDeleted != nil {
			h.OnResourceDeleted(ctx, ev)
		}
	}
}

func (s *Library) emitSourceChanged(ctx context.Context, ev SourceChangedHookEvent) {
	hooks := s.snapshotLifecycleHooks()
	for _, h := range hooks {
		if h.OnSourceChanged != nil {
			h.OnSourceChanged(ctx, ev)
		}
	}
}
