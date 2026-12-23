package main

import (
	"runtime"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/internal/shell"
)

// windowSlot 持有「当前主窗口」这一个可变槽位及其代际号，是 Wails WebviewWindow 的极薄适配器。
// 所有存在态（可见 / 藏进托盘 / 轻量模式 / 退出）均由 internal/shell.DesktopShell 拥有；
// windowSlot 只负责窗口创建、显隐、按代际号销毁/解绑与向当前窗口发射事件。
//
// Create / Show / Hide / Destroy / Detach 均假定在启动主协程（app.Run 前）或 Wails main queue
// 调用，内部不再二次嵌套 application.InvokeSync。
type windowSlot struct {
	app     *application.App
	options application.WebviewWindowOptions

	mu          sync.RWMutex
	current     *application.WebviewWindow
	currentID   uint64
	onCreated   func()
	onDestroyed func()
}

func newWindowSlot(app *application.App, options application.WebviewWindowOptions) *windowSlot {
	return &windowSlot{app: app, options: options}
}

// SetLifecycleHooks 注册窗口创建与销毁/解绑时的通知回调；回调始终在释放 windowSlot 锁后执行。
func (s *windowSlot) SetLifecycleHooks(onCreated, onDestroyed func()) {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.onCreated = onCreated
	s.onDestroyed = onDestroyed
	s.mu.Unlock()
}

func (s *windowSlot) Window() *application.WebviewWindow {
	if s == nil {
		return nil
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.current
}

func (s *windowSlot) isCurrent(windowID uint64) bool {
	if s == nil || windowID == 0 {
		return false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.currentID == windowID
}

// Create 创建指定代际号的主窗口并挂载平台事件钩子。
// WindowClosing 在进入 InvokeSync 前先通过本层 isCurrent(windowID) 零竞争放行旧窗口关闭，
// 避免 Destroy 同步触发关闭回调时与 main queue 互等，且不反向依赖 DesktopShell。
func (s *windowSlot) Create(windowID uint64, hooks shell.WindowHooks) *application.WebviewWindow {
	window := s.app.Window.NewWithOptions(s.options)

	s.mu.Lock()
	s.current = window
	s.currentID = windowID
	onCreated := s.onCreated
	s.mu.Unlock()

	if onCreated != nil {
		onCreated()
	}

	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if !s.isCurrent(windowID) {
			return
		}
		if hooks.OnClosing != nil {
			application.InvokeSync(func() {
				hooks.OnClosing(event.Cancel)
			})
		}
	})
	window.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
		window.EmitEvent(libraryService.FileDropEventName, event.Context().DroppedFiles())
	})
	window.OnWindowEvent(events.Common.WindowShow, func(_ *application.WindowEvent) {
		window.SetMinSize(minWindowWidth, minWindowHeight)
	})
	if runtime.GOOS == "darwin" {
		// Wails v3.1.0 进入全屏前会把 NSWindow minSize 清零，退出全屏后未恢复；
		// 在退出全屏时显式补回最小窗口尺寸限制。
		window.OnWindowEvent(events.Mac.WindowDidExitFullScreen, func(_ *application.WindowEvent) {
			window.SetMinSize(minWindowWidth, minWindowHeight)
		})
	}
	window.OnWindowEvent(events.Common.WindowRuntimeReady, func(_ *application.WindowEvent) {
		if !s.isCurrent(windowID) {
			return
		}
		application.InvokeAsync(func() {
			if s.Window() == window {
				window.SetMinSize(minWindowWidth, minWindowHeight)
			}
			if hooks.OnRuntimeReady != nil {
				hooks.OnRuntimeReady()
			}
		})
	})

	return window
}

// Show 将当前主窗口从最小化或隐藏态恢复并置前聚焦。
func (s *windowSlot) Show() {
	presentMainWindow(s.Window())
}

// Hide 隐藏当前主窗口（保留 WebView 驻留内存）。
func (s *windowSlot) Hide() {
	if window := s.Window(); window != nil {
		window.Hide()
	}
}

// Destroy 仅当槽位当前窗口与 windowID 匹配且 windowID != 0 时置空槽位并关闭窗口释放 WebView。
// 先置空 currentID 再调用 Close()，确保同步或异步到达的 WindowClosing 立即放行。
func (s *windowSlot) Destroy(windowID uint64) {
	if s == nil || windowID == 0 {
		return
	}
	s.mu.Lock()
	if s.currentID != windowID {
		s.mu.Unlock()
		return
	}
	window := s.current
	s.current = nil
	s.currentID = 0
	onDestroyed := s.onDestroyed
	s.mu.Unlock()

	if onDestroyed != nil {
		onDestroyed()
	}
	if window != nil {
		window.Close()
	}
}

// Detach 在退出放行时清理当前窗口槽位（不调用 Close），阻止退出排空期间继续向销毁中窗口发射事件。
func (s *windowSlot) Detach(windowID uint64) {
	if s == nil || windowID == 0 {
		return
	}
	detached := false
	s.mu.Lock()
	if s.currentID == windowID {
		s.current = nil
		s.currentID = 0
		detached = true
	}
	onDestroyed := s.onDestroyed
	s.mu.Unlock()

	if detached && onDestroyed != nil {
		onDestroyed()
	}
}

// emitToCurrentWindow 把应用级事件发往当前 WebView；轻量模式或退出中无窗口时静默丢弃。
func emitToCurrentWindow(windows *windowSlot, name string, data ...any) {
	_ = tryEmitToCurrentWindow(windows, name, data...)
}

// tryEmitToCurrentWindow 尝试把应用级事件发往当前 WebView，若当前存在活跃窗口返回 true，否则返回 false。
func tryEmitToCurrentWindow(windows *windowSlot, name string, data ...any) bool {
	if window := windows.Window(); window != nil {
		window.EmitEvent(name, data...)
		return true
	}
	return false
}
