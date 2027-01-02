package extensions

// cspell:ignore nolint gosec

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	extShutdownTimeout = 2 * time.Second
	extKillWaitTimeout = 1 * time.Second
	extMCPListTimeout  = 5 * time.Second
)

type startInFlight struct {
	done chan struct{}
	err  error
}

type extensionProcess struct {
	extID    string
	cmd      *exec.Cmd
	rpc      *rpcConn
	stdin    io.WriteCloser
	stdout   io.ReadCloser
	exited   chan struct{}
	stopping atomic.Bool
}

type runtimeManagerOptions struct {
	userDir           string
	dataDir           string
	goos              string
	goarch            string
	library           HostLibraryAPI
	netFetcher        HostNetFetcher
	emitter           EventEmitter
	onMCPToolsChanged func(extID string, tools []ExtensionMCPTool)
}

// runtimeManager 管理全部自带 backend 进程的扩展子进程生命周期与双向 JSON-RPC 会话。
type runtimeManager struct {
	mu        sync.Mutex
	processes map[string]*extensionProcess
	starting  map[string]*startInFlight
	stopping  map[string]*extensionProcess

	userDir           string
	dataDir           string
	goos              string
	goarch            string
	library           HostLibraryAPI
	netFetcher        HostNetFetcher
	emitter           EventEmitter
	onMCPToolsChanged func(extID string, tools []ExtensionMCPTool)

	// commandBuilder 仅用于包内测试注入 TestHelperProcess mock 子进程。
	commandBuilder func(binPath string, extID string) *exec.Cmd
}

func newRuntimeManager(opts runtimeManagerOptions) *runtimeManager {
	goos := strings.TrimSpace(opts.goos)
	if goos == "" {
		goos = runtime.GOOS
	}
	goarch := strings.TrimSpace(opts.goarch)
	if goarch == "" {
		goarch = runtime.GOARCH
	}
	dataDir := strings.TrimSpace(opts.dataDir)
	if dataDir == "" && strings.TrimSpace(opts.userDir) != "" {
		dataDir = filepath.Dir(opts.userDir)
	}
	return &runtimeManager{
		processes:         make(map[string]*extensionProcess),
		starting:          make(map[string]*startInFlight),
		stopping:          make(map[string]*extensionProcess),
		userDir:           opts.userDir,
		dataDir:           dataDir,
		goos:              goos,
		goarch:            goarch,
		library:           opts.library,
		netFetcher:        opts.netFetcher,
		emitter:           opts.emitter,
		onMCPToolsChanged: opts.onMCPToolsChanged,
	}
}

func (m *runtimeManager) extensionDataDir(extID string) string {
	return filepath.Join(m.dataDir, "extensions-data", extID)
}

func (m *runtimeManager) resolveExecutablePath(st ExtensionState) (string, error) {
	if st.Manifest.Backend == nil || strings.TrimSpace(st.Manifest.Backend.Entry) == "" {
		return "", fmt.Errorf("%w: %s", ErrBackendNotFound, st.Manifest.ID)
	}
	entry := strings.TrimSpace(st.Manifest.Backend.Entry)
	rel := backendBinaryRelPath(m.goos, m.goarch, entry)
	srcPath := filepath.Join(m.userDir, st.Manifest.ID, filepath.FromSlash(rel))

	if m.goos != "windows" {
		return srcPath, nil
	}
	return m.stageWindowsBinary(st.Manifest.ID, entry, srcPath)
}

// stageWindowsBinary 将扩展可执行文件原子复制到 extensions-runtime/<id>/<sha256[:16]>/<entry>.exe，
// 以规避 Windows 上运行中二进制占用安装目录导致更新/卸载失败。
func (m *runtimeManager) stageWindowsBinary(extID, entry, srcPath string) (string, error) {
	srcHash, err := sha256FileHex(srcPath)
	if err != nil {
		return "", fmt.Errorf("hash extension binary %s: %w", srcPath, err)
	}
	shortHash := srcHash
	if len(shortHash) > 16 {
		shortHash = shortHash[:16]
	}

	destDir := filepath.Join(m.dataDir, "extensions-runtime", extID, shortHash)
	if err := os.MkdirAll(destDir, 0o750); err != nil {
		return "", fmt.Errorf("create runtime staging dir %s: %w", destDir, err)
	}
	destPath := filepath.Join(destDir, entry+".exe")

	if existingHash, err := sha256FileHex(destPath); err == nil && existingHash == srcHash {
		return destPath, nil
	}

	srcFile, err := os.Open(srcPath) //nolint:gosec // srcPath is resolved from validated extension manifest inside userDir
	if err != nil {
		return "", fmt.Errorf("open extension binary %s: %w", srcPath, err)
	}
	defer func() {
		_ = srcFile.Close()
	}()

	tmpFile, err := os.CreateTemp(destDir, entry+"-*.tmp")
	if err != nil {
		return "", fmt.Errorf("create temp runtime binary in %s: %w", destDir, err)
	}
	tmpPath := tmpFile.Name()
	cleanupTmp := true
	defer func() {
		if cleanupTmp {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := io.Copy(tmpFile, srcFile); err != nil {
		_ = tmpFile.Close()
		return "", fmt.Errorf("copy extension binary to %s: %w", tmpPath, err)
	}
	if err := tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return "", fmt.Errorf("sync temp runtime binary %s: %w", tmpPath, err)
	}
	if err := tmpFile.Close(); err != nil {
		return "", fmt.Errorf("close temp runtime binary %s: %w", tmpPath, err)
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		return "", fmt.Errorf("rename temp runtime binary to %s: %w", destPath, err)
	}
	cleanupTmp = false

	verifiedHash, err := sha256FileHex(destPath)
	if err != nil {
		return "", fmt.Errorf("verify runtime binary %s: %w", destPath, err)
	}
	if verifiedHash != srcHash {
		_ = os.Remove(destPath)
		return "", fmt.Errorf("runtime binary checksum mismatch for %s", extID)
	}
	return destPath, nil
}

// Start 幂等启动指定扩展的后端子进程并初始化 MCP 工具列表。
func (m *runtimeManager) Start(ctx context.Context, st ExtensionState) error {
	extID := st.Manifest.ID
	if !IsValidExtensionID(extID) {
		return fmt.Errorf("%w: %q", ErrInvalidExtensionID, extID)
	}
	if st.Manifest.Backend == nil || strings.TrimSpace(st.Manifest.Backend.Entry) == "" {
		return fmt.Errorf("%w: %s", ErrBackendNotFound, extID)
	}

	var flight *startInFlight
	for {
		m.mu.Lock()
		if stoppingProc, busy := m.stopping[extID]; busy {
			m.mu.Unlock()
			select {
			case <-stoppingProc.exited:
				continue
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		if _, running := m.processes[extID]; running {
			m.mu.Unlock()
			return nil
		}
		if inFlight, busy := m.starting[extID]; busy {
			m.mu.Unlock()
			select {
			case <-inFlight.done:
				return inFlight.err
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		flight = &startInFlight{done: make(chan struct{})}
		m.starting[extID] = flight
		m.mu.Unlock()
		break
	}

	err := m.startUnlocked(ctx, st)

	m.mu.Lock()
	flight.err = err
	delete(m.starting, extID)
	close(flight.done)
	m.mu.Unlock()
	return err
}

func (m *runtimeManager) startUnlocked(ctx context.Context, st ExtensionState) error {
	extID := st.Manifest.ID
	extDataDir := m.extensionDataDir(extID)
	if err := os.MkdirAll(extDataDir, 0o750); err != nil {
		return fmt.Errorf("create extension data dir %s: %w", extDataDir, err)
	}

	var binPath string
	var err error
	if m.commandBuilder != nil {
		entry := strings.TrimSpace(st.Manifest.Backend.Entry)
		binPath = filepath.Join(m.userDir, extID, filepath.FromSlash(backendBinaryRelPath(m.goos, m.goarch, entry)))
	} else {
		binPath, err = m.resolveExecutablePath(st)
		if err != nil {
			return err
		}
		info, statErr := os.Stat(binPath)
		if statErr != nil {
			return fmt.Errorf("stat extension binary %s: %w", binPath, statErr)
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("extension binary %s is not a regular file", binPath)
		}
	}

	var cmd *exec.Cmd
	if m.commandBuilder != nil {
		cmd = m.commandBuilder(binPath, extID)
	} else {
		cmd = exec.Command(binPath) //nolint:gosec // binPath is a validated executable inside userDir or staged runtimeDir
	}
	cmd.Dir = extDataDir
	baseEnv := cmd.Env
	if len(baseEnv) == 0 {
		baseEnv = os.Environ()
	}
	cmd.Env = append(
		baseEnv,
		"INTERWEAVE_EXT_ID="+extID,
		"INTERWEAVE_EXT_DATA_DIR="+extDataDir,
		"INTERWEAVE_EXT_CONNECTIVITY="+string(st.Manifest.Connectivity),
	)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return fmt.Errorf("create stdin pipe for %s: %w", extID, err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return fmt.Errorf("create stdout pipe for %s: %w", extID, err)
	}
	cmd.Stderr = os.Stderr

	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		return fmt.Errorf("start extension process %s: %w", extID, err)
	}

	dispatcher := &hostDispatcher{
		extensionID:  extID,
		connectivity: st.Manifest.Connectivity,
		library:      m.library,
		netFetcher:   m.netFetcher,
		emitter:      m.emitter,
	}
	rpc := newRPCConn(stdout, stdin, stdin, dispatcher.handle)
	proc := &extensionProcess{
		extID:  extID,
		cmd:    cmd,
		rpc:    rpc,
		stdin:  stdin,
		stdout: stdout,
		exited: make(chan struct{}),
	}

	m.mu.Lock()
	m.processes[extID] = proc
	m.mu.Unlock()

	go m.monitorProcess(proc)

	tools := m.fetchMCPTools(ctx, extID, rpc)
	m.mu.Lock()
	stillActive := m.processes[extID] == proc && !proc.stopping.Load()
	cb := m.onMCPToolsChanged
	m.mu.Unlock()
	if stillActive && cb != nil {
		cb(extID, tools)
	}
	return nil
}

func (m *runtimeManager) monitorProcess(proc *extensionProcess) {
	err := proc.cmd.Wait()
	_ = proc.rpc.Close()
	_ = proc.stdin.Close()
	close(proc.exited)

	if proc.stopping.Load() {
		return
	}

	log.Printf("interweave: extensions: process %s exited unexpectedly: %v", proc.extID, err)
	m.mu.Lock()
	if cur, ok := m.processes[proc.extID]; ok && cur == proc {
		delete(m.processes, proc.extID)
	}
	cb := m.onMCPToolsChanged
	m.mu.Unlock()

	if cb != nil {
		cb(proc.extID, nil)
	}
}

func (m *runtimeManager) fetchMCPTools(ctx context.Context, extID string, rpc *rpcConn) []ExtensionMCPTool {
	listCtx, cancel := context.WithTimeout(ctx, extMCPListTimeout)
	defer cancel()

	var resp struct {
		Tools []ExtensionMCPTool `json:"tools"`
	}
	err := rpc.Call(listCtx, "extension.mcpListTools", map[string]any{}, &resp)
	if err != nil {
		var re *rpcError
		if errors.As(err, &re) && re.Code == rpcCodeMethodNotFound {
			return nil
		}
		log.Printf("interweave: extensions: mcpListTools failed for %s: %v", extID, err)
		return nil
	}
	return resp.Tools
}

// Stop 优雅停止指定扩展子进程：等待进行中的启动完成 -> shutdown RPC(2s) -> 关闭 stdin -> 等退出(1s) 否则 Kill。
func (m *runtimeManager) Stop(ctx context.Context, extID string) error {
	var (
		proc *extensionProcess
		ok   bool
		cb   func(extID string, tools []ExtensionMCPTool)
	)
	for {
		m.mu.Lock()
		if flight, busy := m.starting[extID]; busy {
			m.mu.Unlock()
			select {
			case <-flight.done:
				continue
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		proc, ok = m.processes[extID]
		if ok {
			delete(m.processes, extID)
			proc.stopping.Store(true)
			m.stopping[extID] = proc
		}
		cb = m.onMCPToolsChanged
		m.mu.Unlock()
		break
	}

	if !ok {
		return nil
	}

	shutdownCtx, cancel := context.WithTimeout(ctx, extShutdownTimeout)
	_ = proc.rpc.Call(shutdownCtx, "extension.shutdown", map[string]any{}, nil)
	cancel()

	_ = proc.stdin.Close()
	_ = proc.rpc.Close()

	select {
	case <-proc.exited:
	case <-time.After(extKillWaitTimeout):
		if proc.cmd.Process != nil {
			_ = proc.cmd.Process.Kill()
		}
		<-proc.exited
	}

	m.mu.Lock()
	if cur, exists := m.stopping[extID]; exists && cur == proc {
		delete(m.stopping, extID)
	}
	_, hasReplacement := m.processes[extID]
	m.mu.Unlock()

	if !hasReplacement && cb != nil {
		cb(extID, nil)
	}
	return nil
}

// StartAll 启动全部已启用且自带 backend 的扩展；单扩展失败仅记日志不阻塞其他扩展。
func (m *runtimeManager) StartAll(ctx context.Context, states []ExtensionState) {
	for _, st := range states {
		if !st.Installed || !st.Enabled {
			continue
		}
		if st.Manifest.Backend == nil || strings.TrimSpace(st.Manifest.Backend.Entry) == "" {
			continue
		}
		if err := m.Start(ctx, st); err != nil {
			log.Printf("interweave: extensions: failed to start %s: %v", st.Manifest.ID, err)
		}
	}
}

// Shutdown 并发停止全部运行中的扩展子进程。
func (m *runtimeManager) Shutdown(ctx context.Context) {
	m.mu.Lock()
	ids := make([]string, 0, len(m.processes))
	for id := range m.processes {
		ids = append(ids, id)
	}
	m.mu.Unlock()

	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Add(1)
		go func(extID string) {
			defer wg.Done()
			_ = m.Stop(ctx, extID)
		}(id)
	}
	wg.Wait()
}

func (m *runtimeManager) getRunning(extID string) (*extensionProcess, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	proc, ok := m.processes[extID]
	return proc, ok
}

// Invoke 调用指定扩展的 extension.invoke RPC 方法，透传 JSON 字符串；若未启动则懒启动。
func (m *runtimeManager) Invoke(ctx context.Context, st ExtensionState, action string, payloadJSON string) (string, error) {
	extID := st.Manifest.ID
	proc, ok := m.getRunning(extID)
	if !ok {
		if err := m.Start(ctx, st); err != nil {
			return "", err
		}
		proc, ok = m.getRunning(extID)
		if !ok {
			return "", fmt.Errorf("extension process %s is not running after start", extID)
		}
	}

	rawPayload := json.RawMessage("null")
	if trimmed := strings.TrimSpace(payloadJSON); trimmed != "" {
		if !json.Valid([]byte(trimmed)) {
			return "", fmt.Errorf("invalid payloadJSON for %s.%s", extID, action)
		}
		rawPayload = json.RawMessage(trimmed)
	}

	var result json.RawMessage
	err := proc.rpc.Call(ctx, "extension.invoke", map[string]any{
		"action":  action,
		"payload": rawPayload,
	}, &result)
	if err != nil {
		return "", err
	}
	return string(result), nil
}

// DispatchHostEvent 若指定扩展正在运行，向其派发 extension.hostEvent 单向通知。
func (m *runtimeManager) DispatchHostEvent(_ context.Context, extID string, eventName string, payload any) error {
	proc, ok := m.getRunning(extID)
	if !ok {
		return nil
	}
	return proc.rpc.Notify("extension.hostEvent", map[string]any{
		"event":   eventName,
		"payload": payload,
	})
}

// CallMCPTool 调用运行中扩展的 extension.mcpCallTool 方法。
func (m *runtimeManager) CallMCPTool(ctx context.Context, extID string, toolName string, argsJSON string) (string, error) {
	proc, ok := m.getRunning(extID)
	if !ok {
		return "", fmt.Errorf("extension %s is not running", extID)
	}
	if strings.TrimSpace(toolName) == "" {
		return "", fmt.Errorf("mcp tool name is required")
	}

	rawArgs := json.RawMessage("{}")
	if trimmed := strings.TrimSpace(argsJSON); trimmed != "" {
		if !json.Valid([]byte(trimmed)) {
			return "", fmt.Errorf("invalid argsJSON for mcp tool %s", toolName)
		}
		rawArgs = json.RawMessage(trimmed)
	}

	var result json.RawMessage
	err := proc.rpc.Call(ctx, "extension.mcpCallTool", map[string]any{
		"name":      toolName,
		"arguments": rawArgs,
	}, &result)
	if err != nil {
		return "", err
	}
	return string(result), nil
}
