//go:build linux

package updater

import (
	"sync"
	"sync/atomic"
)

// linuxUISink 抽象底层 GTK4 面板动作，便于纯 Go 调度与防 UAF 逻辑在 headless 环境下做 -race 单测。
type linuxUISink interface {
	ScheduleRender(flush func()) bool
	RenderOnMain(snap UISnapshot)
	Focus()
	Hide()
	Close()
}

// linuxUIScheduler 承担高频下载进度快照合并（coalescing）、原子关闭防 UAF 与事件回调分发，
// 确保永远不向 C 层传递 Go 指针，且 Close 后丢弃一切迟到的刷新。
type linuxUIScheduler struct {
	sink linuxUISink

	mu         sync.Mutex
	handler    func(UIEvent)
	pending    UISnapshot
	hasPending bool
	scheduled  bool
	closed     atomic.Bool
}

func newLinuxUIScheduler(sink linuxUISink) *linuxUIScheduler {
	return &linuxUIScheduler{sink: sink}
}

func (s *linuxUIScheduler) SetEventHandler(handler func(UIEvent)) {
	s.mu.Lock()
	s.handler = handler
	s.mu.Unlock()
}

func (s *linuxUIScheduler) Emit(ev UIEvent) {
	if s.closed.Load() {
		return
	}
	s.mu.Lock()
	h := s.handler
	s.mu.Unlock()
	if h != nil {
		h(ev)
	}
}

func (s *linuxUIScheduler) Render(snap UISnapshot) {
	if s.closed.Load() || s.sink == nil {
		return
	}
	s.mu.Lock()
	if s.closed.Load() {
		s.mu.Unlock()
		return
	}
	s.pending = snap
	s.hasPending = true
	if s.scheduled {
		s.mu.Unlock()
		return
	}
	s.scheduled = true
	s.mu.Unlock()

	if !s.sink.ScheduleRender(s.flushOnMain) {
		s.mu.Lock()
		s.scheduled = false
		s.mu.Unlock()
	}
}

func (s *linuxUIScheduler) flushOnMain() {
	if s.closed.Load() || s.sink == nil {
		return
	}
	s.mu.Lock()
	s.scheduled = false
	if s.closed.Load() || !s.hasPending {
		s.hasPending = false
		s.mu.Unlock()
		return
	}
	snap := s.pending
	s.hasPending = false
	s.mu.Unlock()

	s.sink.RenderOnMain(snap)
}

func (s *linuxUIScheduler) Focus() {
	if s.closed.Load() || s.sink == nil {
		return
	}
	s.sink.Focus()
}

func (s *linuxUIScheduler) Hide() {
	if s.closed.Load() || s.sink == nil {
		return
	}
	s.sink.Hide()
}

func (s *linuxUIScheduler) Close() {
	if !s.closed.CompareAndSwap(false, true) {
		return
	}
	s.mu.Lock()
	s.hasPending = false
	s.scheduled = false
	s.mu.Unlock()
	if s.sink != nil {
		s.sink.Close()
	}
}
