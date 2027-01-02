package extensions

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

// EventEmitter 负责向当前活跃窗口广播扩展事件。
type EventEmitter func(name string, data any)

// ProxyFunc 与 http.Transport.Proxy 同构，允许注入系统代理读取器。
type ProxyFunc func(*http.Request) (*url.URL, error)

// ServiceOptions 配置扩展生命周期 Service。
type ServiceOptions struct {
	BuiltinManifestFS    fs.FS
	BuiltinAssetsFS      fs.FS
	UserDir              string
	DataDir              string
	EventEmitter         EventEmitter
	HostLibrary          HostLibraryAPI
	HostNet              HostNetFetcher
	OnMCPToolsChanged    func(extID string, tools []ExtensionMCPTool)
	ReleasesRepository   string
	ReleasesIndexBaseURL string
	ReleasesAPIBaseURL   string
	Proxy                ProxyFunc
	GOOS                 string
	GOARCH               string
	AllowCustomHost      bool
}

// Service 管理扩展清单发现、安装/卸载持久化与插件自有后端调用分发。
type Service struct {
	mu                sync.RWMutex
	builtinManifestFS fs.FS
	builtinAssetsFS   fs.FS
	userDir           string
	emitter           EventEmitter
	hostLibrary       HostLibraryAPI
	runtime           *runtimeManager
	revision          uint64
	states            map[string]ExtensionState
	builtinCatalog    map[string]Manifest
	installing        map[string]struct{}
	releaseClient     *releaseDownloader
}

// NewService 初始化扩展生命周期 Service，清理遗留临时文件并加载内置与第三方扩展。
func NewService(opts ServiceOptions) *Service {
	cleanupStaleStateTemps(opts.UserDir)
	discovered, catalog := discoverExtensions(opts.BuiltinManifestFS, opts.UserDir)
	goos := strings.TrimSpace(opts.GOOS)
	if goos == "" {
		goos = runtime.GOOS
	}
	goarch := strings.TrimSpace(opts.GOARCH)
	if goarch == "" {
		goarch = runtime.GOARCH
	}
	return &Service{
		builtinManifestFS: opts.BuiltinManifestFS,
		builtinAssetsFS:   opts.BuiltinAssetsFS,
		userDir:           opts.UserDir,
		emitter:           opts.EventEmitter,
		hostLibrary:       opts.HostLibrary,
		runtime: newRuntimeManager(runtimeManagerOptions{
			userDir:           opts.UserDir,
			dataDir:           opts.DataDir,
			goos:              goos,
			goarch:            goarch,
			library:           opts.HostLibrary,
			netFetcher:        opts.HostNet,
			emitter:           opts.EventEmitter,
			onMCPToolsChanged: opts.OnMCPToolsChanged,
		}),
		states:         discovered,
		builtinCatalog: catalog,
		installing:     make(map[string]struct{}),
		releaseClient: newReleaseDownloader(releaseDownloaderOptions{
			Repository:      opts.ReleasesRepository,
			IndexBaseURL:    opts.ReleasesIndexBaseURL,
			APIBaseURL:      opts.ReleasesAPIBaseURL,
			Proxy:           opts.Proxy,
			GOOS:            goos,
			GOARCH:          goarch,
			AllowCustomHost: opts.AllowCustomHost,
		}),
	}
}

// List 返回全部扩展的清单、来源、安装与启用状态。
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

// SetEnabled 更新已安装扩展的启用状态，未安装扩展返回 ErrExtensionNotInstalled。
func (s *Service) SetEnabled(id string, enabled bool) error {
	if !IsValidExtensionID(id) {
		return fmt.Errorf("%w: %q", ErrInvalidExtensionID, id)
	}

	s.mu.Lock()
	if _, busy := s.installing[id]; busy {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrInstallInProgress, id)
	}
	st, ok := s.states[id]
	if !ok {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrExtensionNotFound, id)
	}
	if !st.Installed {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrExtensionNotInstalled, id)
	}
	if err := writeEnabledState(s.userDir, id, enabled); err != nil {
		s.mu.Unlock()
		return err
	}
	st.Enabled = enabled
	s.states[id] = st
	stCopy := cloneExtensionState(st)
	s.revision++
	rev := s.revision
	emitter := s.emitter
	s.mu.Unlock()

	if !enabled {
		if s.runtime != nil {
			if err := s.runtime.Stop(context.Background(), id); err != nil {
				log.Printf("interweave: extensions: stop %s on disable failed: %v", id, err)
			}
		}
	} else if stCopy.Manifest.Backend != nil && strings.TrimSpace(stCopy.Manifest.Backend.Entry) != "" {
		if s.runtime != nil {
			if err := s.runtime.Start(context.Background(), stCopy); err != nil {
				log.Printf("interweave: extensions: start %s on enable failed: %v", id, err)
			}
		}
	}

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

// Uninstall 直接卸载指定扩展：
//   - 内置扩展：删除 userDir/<id>/ 后恢复内置目录清单并回到未安装态；
//   - 第三方扩展：删除 userDir/<id>/ 并从扩展列表彻底移除。
func (s *Service) Uninstall(id string) error {
	if !IsValidExtensionID(id) {
		return fmt.Errorf("%w: %q", ErrInvalidExtensionID, id)
	}

	s.mu.Lock()
	if _, busy := s.installing[id]; busy {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrInstallInProgress, id)
	}
	st, ok := s.states[id]
	if !ok {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrExtensionNotFound, id)
	}
	if !st.Installed {
		s.mu.Unlock()
		return nil
	}
	if strings.TrimSpace(s.userDir) == "" {
		s.mu.Unlock()
		return fmt.Errorf("extensions user directory is empty")
	}
	hostLibrary := s.hostLibrary
	rt := s.runtime
	s.installing[id] = struct{}{}
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		delete(s.installing, id)
		s.mu.Unlock()
	}()

	if rt != nil {
		if err := rt.Stop(context.Background(), id); err != nil {
			log.Printf("interweave: extensions: stop %s before uninstall failed: %v", id, err)
		}
	}
	if hostLibrary != nil {
		if err := hostLibrary.UnprotectAllTagsForExtension(context.Background(), id); err != nil {
			return fmt.Errorf("unprotect tags for extension %s: %w", id, err)
		}
	}

	s.mu.Lock()
	st, ok = s.states[id]
	if !ok {
		s.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrExtensionNotFound, id)
	}
	if !st.Installed {
		s.mu.Unlock()
		return nil
	}

	targetDir := filepath.Join(s.userDir, id)
	if err := removeExtensionDirSafely(targetDir); err != nil {
		s.mu.Unlock()
		return fmt.Errorf("uninstall extension %s: %w", id, err)
	}

	source := st.Source
	if source == SourceBuiltin {
		catalogManifest, hasCatalog := s.builtinCatalog[id]
		if hasCatalog {
			s.states[id] = ExtensionState{
				Manifest:  cloneManifest(catalogManifest),
				Source:    SourceBuiltin,
				Installed: false,
				Enabled:   false,
				SizeBytes: 0,
			}
		} else {
			delete(s.states, id)
		}
	} else {
		delete(s.states, id)
	}

	s.revision++
	rev := s.revision
	emitter := s.emitter
	s.mu.Unlock()

	if emitter != nil {
		emitter(EventName, ExtensionEvent{
			Action:   "uninstalled",
			Revision: rev,
			Payload: map[string]any{
				"id":     id,
				"source": string(source),
			},
		})
	}
	return nil
}

func removeExtensionDirSafely(targetDir string) error {
	info, err := os.Lstat(targetDir)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return os.Remove(targetDir)
	}
	return os.RemoveAll(targetDir)
}

// Invoke 为自带后端进程的扩展提供通用调用分发入口，强制校验扩展已安装且处于启用态。
// 入参与返回值均为 JSON 字符串透传，避免 Wails 绑定生成 encoding 依赖。
func (s *Service) Invoke(ctx context.Context, extensionID string, action string, payloadJSON string) (string, error) {
	if !IsValidExtensionID(extensionID) {
		return "", fmt.Errorf("%w: %q", ErrInvalidExtensionID, extensionID)
	}
	if action == "" {
		return "", fmt.Errorf("extension invoke action is required")
	}

	s.mu.RLock()
	st, ok := s.states[extensionID]
	s.mu.RUnlock()
	if !ok {
		return "", fmt.Errorf("%w: %s", ErrExtensionNotFound, extensionID)
	}
	if !st.Installed || !st.Enabled {
		return "", fmt.Errorf("%w: %s", ErrExtensionDisabled, extensionID)
	}
	if st.Manifest.Backend == nil || st.Manifest.Backend.Entry == "" {
		return "", fmt.Errorf("%w: %s", ErrBackendNotFound, extensionID)
	}
	if s.runtime == nil {
		return "", fmt.Errorf("extension runtime is not initialized for %s", extensionID)
	}
	return s.runtime.Invoke(ctx, cloneExtensionState(st), action, payloadJSON)
}

// StartAllEnabled 启动全部已启用且自带 backend 进程的扩展。
func (s *Service) StartAllEnabled(ctx context.Context) {
	if s.runtime == nil {
		return
	}
	s.runtime.StartAll(ctx, s.List())
}

// Shutdown 停止全部运行中的扩展子进程。
func (s *Service) Shutdown(ctx context.Context) {
	if s.runtime == nil {
		return
	}
	s.runtime.Shutdown(ctx)
}

// DispatchHostEvent 若指定扩展正在运行，向其派发宿主事件通知。
func (s *Service) DispatchHostEvent(ctx context.Context, extID string, eventName string, payload any) error {
	if s.runtime == nil {
		return nil
	}
	return s.runtime.DispatchHostEvent(ctx, extID, eventName, payload)
}

// CallExtensionMCPTool 调用运行中扩展暴露的 MCP 工具。
func (s *Service) CallExtensionMCPTool(ctx context.Context, extID string, toolName string, argsJSON string) (string, error) {
	if !IsValidExtensionID(extID) {
		return "", fmt.Errorf("%w: %q", ErrInvalidExtensionID, extID)
	}
	if s.runtime == nil {
		return "", fmt.Errorf("extension runtime is not initialized for %s", extID)
	}
	return s.runtime.CallMCPTool(ctx, extID, toolName, argsJSON)
}

// lookupAssetSource 返回已知扩展的安装来源、安装状态与启用状态，供静态资产路由中间件判定读取策略。
func (s *Service) lookupAssetSource(id string) (Source, bool, bool, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	st, ok := s.states[id]
	if !ok {
		return "", false, false, false
	}
	return st.Source, st.Installed, st.Enabled, true
}
