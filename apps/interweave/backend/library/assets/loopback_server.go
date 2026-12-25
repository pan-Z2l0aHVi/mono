package assets

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"sync"
	"time"
)

type loopbackServerConfig struct {
	Name              string
	ReadHeaderTimeout time.Duration
	IdleTimeout       time.Duration
	ShutdownTimeout   time.Duration
	DrainTimeout      time.Duration
	Logger            func(format string, args ...any)
	OnClosing         func(w http.ResponseWriter, r *http.Request)
}

// loopbackServer 封装 127.0.0.1:0 本机回环 HTTP 服务的公共生命周期：
// 监听、BaseContext 派发、closingMu 门控的在途 handler 追踪，以及有界 Shutdown + 强断 + 排空。
type loopbackServer struct {
	name            string
	server          *http.Server
	listener        net.Listener
	addr            string
	shutdownTimeout time.Duration
	drainTimeout    time.Duration
	logf            func(format string, args ...any)

	baseCtx    context.Context
	cancelBase context.CancelFunc

	closingMu      sync.RWMutex
	closing        bool
	activeHandlers sync.WaitGroup
	closeOnce      sync.Once
}

func startLoopbackServer(cfg loopbackServerConfig, buildHandler func(srv *loopbackServer) http.Handler) (*loopbackServer, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("listen %s: %w", cfg.Name, err)
	}

	logf := cfg.Logger
	if logf == nil {
		logf = log.Printf
	}
	baseCtx, cancelBase := context.WithCancel(context.Background())

	s := &loopbackServer{
		name:            cfg.Name,
		listener:        ln,
		addr:            ln.Addr().String(),
		shutdownTimeout: cfg.ShutdownTimeout,
		drainTimeout:    cfg.DrainTimeout,
		logf:            logf,
		baseCtx:         baseCtx,
		cancelBase:      cancelBase,
	}

	inner := buildHandler(s)
	onClosing := cfg.OnClosing
	wrapped := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.closingMu.RLock()
		if s.closing {
			s.closingMu.RUnlock()
			if onClosing != nil {
				onClosing(w, r)
				return
			}
			http.Error(w, http.StatusText(http.StatusServiceUnavailable), http.StatusServiceUnavailable)
			return
		}
		s.activeHandlers.Add(1)
		s.closingMu.RUnlock()
		defer s.activeHandlers.Done()

		inner.ServeHTTP(w, r)
	})

	s.server = &http.Server{
		Handler:           wrapped,
		ReadHeaderTimeout: cfg.ReadHeaderTimeout,
		IdleTimeout:       cfg.IdleTimeout,
		BaseContext: func(net.Listener) context.Context {
			return baseCtx
		},
	}

	go func() {
		if serveErr := s.server.Serve(ln); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			s.logf("interweave: %s exited unexpectedly: %v", s.name, serveErr)
		}
	}()

	return s, nil
}

func (s *loopbackServer) Addr() string {
	return s.addr
}

func (s *loopbackServer) BaseContext() context.Context {
	return s.baseCtx
}

// IsClosing 报告服务是否已进入关停态。
func (s *loopbackServer) IsClosing() bool {
	s.closingMu.RLock()
	closing := s.closing
	s.closingMu.RUnlock()
	return closing
}

// RunWhileOpen 在持 closingMu.RLock 期间确认未关停并执行 fn，消除注册操作与 Close() 之间的竞态。
func (s *loopbackServer) RunWhileOpen(fn func()) bool {
	s.closingMu.RLock()
	if s.closing {
		s.closingMu.RUnlock()
		return false
	}
	fn()
	s.closingMu.RUnlock()
	return true
}

// Close 幂等且有界地关停回环服务：置关闭门控 -> 执行可选前置清理 -> 取消 BaseContext ->
// 短超时 Shutdown -> 超时则 Close 强断 -> 带兜底超时排空在途 handler。
func (s *loopbackServer) Close(beforeShutdown func()) {
	if s == nil {
		return
	}
	s.closeOnce.Do(func() {
		s.closingMu.Lock()
		s.closing = true
		s.closingMu.Unlock()

		if beforeShutdown != nil {
			beforeShutdown()
		}

		s.cancelBase()

		shutdownCtx, cancel := context.WithTimeout(context.Background(), s.shutdownTimeout)
		err := s.server.Shutdown(shutdownCtx)
		cancel()
		if err != nil {
			_ = s.server.Close()
		}

		drained := make(chan struct{})
		go func() {
			s.activeHandlers.Wait()
			close(drained)
		}()
		timer := time.NewTimer(s.drainTimeout)
		defer timer.Stop()
		select {
		case <-drained:
		case <-timer.C:
			s.logf("interweave: %s drain timed out after %s", s.name, s.drainTimeout)
		}
	})
}
