package extensions

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"sync"
)

// EventEmitter 负责向当前活跃窗口广播扩展事件。
type EventEmitter func(name string, data any)

// ServiceOptions 配置扩展生命周期 Service。
type ServiceOptions struct {
	BuiltinManifestFS fs.FS
	UserDir           string
	EventEmitter      EventEmitter
}

// Service 管理扩展清单发现、启停持久化与插件自有后端调用分发。
type Service struct {
	mu                sync.RWMutex
	builtinManifestFS fs.FS
	userDir           string
	emitter           EventEmitter
	revision          uint64
	states            map[string]ExtensionState
}

// NewService 初始化扩展生命周期 Service，清理遗留临时文件并加载内置与第三方扩展。
func NewService(opts ServiceOptions) *Service {
	cleanupStaleStateTemps(opts.UserDir)
	discovered := discoverExtensions(opts.BuiltinManifestFS, opts.UserDir)
	return &Service{
		builtinManifestFS: opts.BuiltinManifestFS,
		userDir:           opts.UserDir,
		emitter:           opts.EventEmitter,
		states:            discovered,
	}
}

// List 返回全部扩展的清单、来源与当前启用状态。
func (s *Service) List() []ExtensionState {
	s.mu.RLock()
	defer s.mu.RUnlock()

	list := make([]ExtensionState, 0, len(s.states))
	for _, st := range s.states {
		list = append(list, cloneExtensionState(st))
	}
	sortExtensionStates(list)
	return list
}

// SetEnabled 更新指定扩展的启用状态，原子落盘 <id>/state.json 并广播 extensions:event。
func (s *Service) SetEnabled(id string, enabled bool) error {
	if !IsValidExtensionID(id) {
		return fmt.Errorf("%w: %q", ErrInvalidExtensionID, id)
	}

	s.mu.Lock()
	st, ok := s.states[id]
	if !ok {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrExtensionNotFound, id)
	}
	if err := writeEnabledState(s.userDir, id, enabled); err != nil {
		s.mu.Unlock()
		return err
	}
	st.Enabled = enabled
	s.states[id] = st
	s.revision++
	rev := s.revision
	emitter := s.emitter
	s.mu.Unlock()

	if emitter != nil {
		emitter(EventName, ExtensionEvent{
			Action:   "enabled",
			Revision: rev,
			Payload: map[string]any{
				"id":      id,
				"enabled": enabled,
			},
		})
	}
	return nil
}

// Invoke 为后续自带后端进程的扩展提供通用调用分发入口，强制校验扩展已存在且处于启用态。
func (s *Service) Invoke(_ context.Context, extensionID string, action string, _ json.RawMessage) (json.RawMessage, error) {
	if !IsValidExtensionID(extensionID) {
		return nil, fmt.Errorf("%w: %q", ErrInvalidExtensionID, extensionID)
	}
	if action == "" {
		return nil, fmt.Errorf("extension invoke action is required")
	}

	s.mu.RLock()
	st, ok := s.states[extensionID]
	s.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("%w: %s", ErrExtensionNotFound, extensionID)
	}
	if !st.Enabled {
		return nil, fmt.Errorf("%w: %s", ErrExtensionDisabled, extensionID)
	}
	if st.Manifest.Backend == nil || st.Manifest.Backend.Entry == "" {
		return nil, fmt.Errorf("%w: %s", ErrBackendNotFound, extensionID)
	}
	return nil, fmt.Errorf("extension backend execution is not yet implemented for %s", extensionID)
}

// lookupSource 返回已知扩展的安装来源，供静态资产路由中间件判定读取根目录。
func (s *Service) lookupSource(id string) (Source, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	st, ok := s.states[id]
	if !ok {
		return "", false
	}
	return st.Source, true
}
