package mcp

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"sync"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	minValidPort = 1024
	maxValidPort = 65535

	httpReadHeaderTimeout = 5 * time.Second
	httpReadTimeout       = 10 * time.Second
	httpWriteTimeout      = 15 * time.Second
	httpIdleTimeout       = 60 * time.Second
	httpMaxHeaderBytes    = 64 << 10 // 64 KiB

	gracefulShutdownTimeout = 300 * time.Millisecond
	activeDrainTimeout      = 1500 * time.Millisecond
)

// Options 配置内嵌 MCP 服务实例。
type Options struct {
	Version        string
	Library        LibraryReader
	ReadSettings   SettingsReader
	DBMaxOpenConns int
	OnStatusChange func(Status)
	Logger         func(format string, args ...any)
}

type activeInstance struct {
	port       int
	listenAddr string
	server     *http.Server
	cancelBase context.CancelFunc
}

type desiredState struct {
	enabled bool
	port    int
}

// Server 管理本机内嵌 MCP Streamable HTTP 服务的完整生命周期。
// 所有 net.Listener 与 *http.Server 均由单一后台协调协程（runLoop）独占拥有，
// 对外 Reconcile / Retry 均非阻塞，Close 为不可逆终态关停。
type Server struct {
	sdkServer      *mcpSDK.Server
	sdkHandler     http.Handler
	sem            chan struct{}
	activeHandlers sync.WaitGroup
	onStatusChange func(Status)
	logf           func(format string, args ...any)

	mu                sync.Mutex
	desired           desiredState
	hasDesired        bool
	forceRetry        bool
	permanentlyClosed bool
	status            Status

	wake      chan struct{}
	loopDone  chan struct{}
	closeOnce sync.Once
}

// NewServer 构建 MCP 服务实例并启动单一协调协程（初始处于 stopped 态，待 Reconcile 触发）。
func NewServer(opts Options) (*Server, error) {
	if opts.Library == nil {
		return nil, errors.New("mcp server requires non-nil Library")
	}
	logf := opts.Logger
	if logf == nil {
		logf = log.Printf
	}
	version := opts.Version
	if version == "" {
		version = "dev"
	}

	sdkSrv := mcpSDK.NewServer(&mcpSDK.Implementation{
		Name:    "interweave",
		Version: version,
	}, nil)
	registerLibraryReadTools(sdkSrv, opts.Library, logf)
	registerSettingsReadTools(sdkSrv, opts.ReadSettings)

	sdkHandler := mcpSDK.NewStreamableHTTPHandler(func(*http.Request) *mcpSDK.Server {
		return sdkSrv
	}, &mcpSDK.StreamableHTTPOptions{
		Stateless:                    true,
		JSONResponse:                 true,
		MaxRequestBodyBytes:          maxRequestBodyBytes,
		PropagateRequestCancellation: true,
	})

	maxConcurrent := computeMaxConcurrent(opts.DBMaxOpenConns)

	s := &Server{
		sdkServer:      sdkSrv,
		sdkHandler:     sdkHandler,
		sem:            make(chan struct{}, maxConcurrent),
		onStatusChange: opts.OnStatusChange,
		logf:           logf,
		status: Status{
			State: StateStopped,
		},
		wake:     make(chan struct{}, 1),
		loopDone: make(chan struct{}),
	}
	go s.runLoop()
	return s, nil
}

// computeMaxConcurrent 按 SQLite 连接池上限的半数计算 MCP 并发上限（范围 [2, 4]），
// 为桌面 GUI 与写路径保留至少一半连接余量。
func computeMaxConcurrent(dbMaxOpenConns int) int {
	half := dbMaxOpenConns / 2
	if half < 2 {
		return 2
	}
	if half > 4 {
		return 4
	}
	return half
}

// Status 返回当前 MCP 运行态只读快照（并发安全）。
func (s *Server) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// Reconcile 非阻塞投递最新期望配置（enabled, port）；终态关停后为空操作。
func (s *Server) Reconcile(enabled bool, port int) {
	s.mu.Lock()
	if s.permanentlyClosed {
		s.mu.Unlock()
		return
	}
	s.desired = desiredState{enabled: enabled, port: port}
	s.hasDesired = true
	s.mu.Unlock()
	s.signalWake()
}

// Retry 非阻塞触发一次强制重协调，供用户在释放冲突端口后显式重试。
func (s *Server) Retry() {
	s.mu.Lock()
	if s.permanentlyClosed {
		s.mu.Unlock()
		return
	}
	s.forceRetry = true
	s.mu.Unlock()
	s.signalWake()
}

// Close 幂等且不可逆地关停 MCP 服务：永久拒绝后续 Reconcile，等待协调协程排空并退出，
// 再有界等待全部在途 handler 结束，且终态关停期间静默抑制前端状态事件推送。
func (s *Server) Close() {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.permanentlyClosed = true
		s.mu.Unlock()
		s.signalWake()
		<-s.loopDone

		drained := make(chan struct{})
		go func() {
			s.activeHandlers.Wait()
			close(drained)
		}()
		timer := time.NewTimer(activeDrainTimeout)
		defer timer.Stop()
		select {
		case <-drained:
		case <-timer.C:
			s.logf("interweave: mcp server active handler drain timed out after %s", activeDrainTimeout)
		}
	})
}

func (s *Server) signalWake() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *Server) runLoop() {
	defer close(s.loopDone)
	var active *activeInstance

	for range s.wake {
		for {
			s.mu.Lock()
			closed := s.permanentlyClosed
			hasDesired := s.hasDesired
			target := s.desired
			retry := s.forceRetry
			s.forceRetry = false
			s.mu.Unlock()

			if closed {
				if active != nil {
					s.stopInstance(active)
					active = nil
				}
				s.publishStatus(Status{
					State:       StateStopped,
					DesiredPort: target.port,
					UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
				}, false)
				return
			}

			if !hasDesired {
				break
			}

			active = s.reconcileStep(active, target, retry)

			// 若在协调期间又有新目标态或关闭信号到达，则立即继续循环处理最新态。
			s.mu.Lock()
			pending := s.permanentlyClosed || s.forceRetry || s.desired != target
			s.mu.Unlock()
			if !pending {
				break
			}
		}
	}
}

func (s *Server) reconcileStep(active *activeInstance, target desiredState, forceRetry bool) *activeInstance {
	// 1. 期望关闭
	if !target.enabled {
		if active != nil {
			s.stopInstance(active)
			active = nil
		}
		s.publishStatusIfChanged(Status{
			State:       StateStopped,
			ListenAddr:  "",
			DesiredPort: target.port,
			LastError:   "",
		}, true)
		return nil
	}

	// 2. 端口合法性二次防线
	if target.port < minValidPort || target.port > maxValidPort {
		errMsg := fmt.Sprintf("invalid MCP port %d (must be %d-%d)", target.port, minValidPort, maxValidPort)
		if active != nil {
			s.publishStatusIfChanged(Status{
				State:       StateRunning,
				ListenAddr:  active.listenAddr,
				DesiredPort: target.port,
				LastError:   errMsg,
			}, true)
			return active
		}
		s.publishStatusIfChanged(Status{
			State:       StateError,
			ListenAddr:  "",
			DesiredPort: target.port,
			LastError:   errMsg,
		}, true)
		return nil
	}

	// 3. 已在期望端口运行且非强制重试 → 幂等 no-op（确保清理遗留错误）
	if active != nil && active.port == target.port && !forceRetry {
		s.publishStatusIfChanged(Status{
			State:       StateRunning,
			ListenAddr:  active.listenAddr,
			DesiredPort: target.port,
			LastError:   "",
		}, true)
		return active
	}
	if active != nil && active.port == target.port && forceRetry {
		return active
	}

	// 4. listen-before-stop：先尝试绑定新端口，失败则保留旧实例不中断
	nextInst, err := s.startInstance(target.port)
	if err != nil {
		s.logf("interweave: mcp server failed to listen on 127.0.0.1:%d: %v", target.port, err)
		if active != nil {
			s.publishStatusIfChanged(Status{
				State:       StateRunning,
				ListenAddr:  active.listenAddr,
				DesiredPort: target.port,
				LastError:   err.Error(),
			}, true)
			return active
		}
		s.publishStatusIfChanged(Status{
			State:       StateError,
			ListenAddr:  "",
			DesiredPort: target.port,
			LastError:   err.Error(),
		}, true)
		return nil
	}

	// 新监听已就绪，优雅排空旧实例
	if active != nil {
		s.stopInstance(active)
	}
	s.publishStatusIfChanged(Status{
		State:       StateRunning,
		ListenAddr:  nextInst.listenAddr,
		DesiredPort: target.port,
		LastError:   "",
	}, true)
	return nextInst
}

func (s *Server) startInstance(port int) (*activeInstance, error) {
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}

	baseCtx, cancelBase := context.WithCancel(context.Background())
	handler := buildHTTPHandler(s.sdkHandler, middlewareConfig{
		expectedPort:   port,
		sem:            s.sem,
		activeHandlers: &s.activeHandlers,
		logf:           s.logf,
	})
	httpSrv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: httpReadHeaderTimeout,
		ReadTimeout:       httpReadTimeout,
		WriteTimeout:      httpWriteTimeout,
		IdleTimeout:       httpIdleTimeout,
		MaxHeaderBytes:    httpMaxHeaderBytes,
		BaseContext: func(net.Listener) context.Context {
			return baseCtx
		},
	}

	go func() {
		if serveErr := httpSrv.Serve(ln); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			s.logf("interweave: mcp server on %s exited unexpectedly: %v", addr, serveErr)
		}
	}()

	return &activeInstance{
		port:       port,
		listenAddr: ln.Addr().String(),
		server:     httpSrv,
		cancelBase: cancelBase,
	}, nil
}

// stopInstance 严格按 ADR-0027 §1 顺序关停：
// 先 300ms Shutdown 拒收新连接并等待短请求自然完成 → 超时后再取消 BaseContext 并 Close 强断。
func (s *Server) stopInstance(inst *activeInstance) {
	shutdownCtx, cancel := context.WithTimeout(context.Background(), gracefulShutdownTimeout)
	err := inst.server.Shutdown(shutdownCtx)
	cancel()
	if err != nil {
		inst.cancelBase()
		_ = inst.server.Close()
		return
	}
	inst.cancelBase()
}

func (s *Server) publishStatusIfChanged(next Status, notify bool) {
	s.mu.Lock()
	same := s.status.State == next.State &&
		s.status.ListenAddr == next.ListenAddr &&
		s.status.DesiredPort == next.DesiredPort &&
		s.status.LastError == next.LastError
	if same {
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()
	next.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	s.publishStatus(next, notify)
}

func (s *Server) publishStatus(next Status, notify bool) {
	s.mu.Lock()
	s.status = next
	cb := s.onStatusChange
	closed := s.permanentlyClosed
	s.mu.Unlock()

	// 锁外触发回调防重入死锁；终态关停期间静默抑制前端事件推送。
	if notify && !closed && cb != nil {
		cb(next)
	}
}
