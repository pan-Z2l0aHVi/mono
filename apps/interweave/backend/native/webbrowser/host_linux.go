//go:build linux && cgo && !purego

package webbrowser

/*
#cgo pkg-config: gtk4 webkitgtk-6.0

#include <stdlib.h>
#include "host_linux.h"
*/
import "C"

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"unsafe"
)

var (
	linuxHostSeq atomic.Uintptr
	linuxHostsMu sync.RWMutex
	linuxHosts   = map[uintptr]*linuxHost{}
)

type linuxHost struct {
	id             uintptr
	ptr            unsafe.Pointer
	blockedOrigins []string
	callbacks      HostCallbacks
}

func newPlatformHost(cfg HostConfig) (Host, error) {
	if cfg.PreviewNativeWindow == nil {
		return nil, errors.New("linux web browser host requires preview GtkWindow")
	}
	dataDir := filepath.Join(cfg.StorageDir, "web-preview-webkit", "data")
	cacheDir := filepath.Join(cfg.StorageDir, "web-preview-webkit", "cache")
	_ = os.MkdirAll(dataDir, 0o755)
	_ = os.MkdirAll(cacheDir, 0o755)

	hostID := linuxHostSeq.Add(1)
	h := &linuxHost{
		id:             hostID,
		blockedOrigins: append([]string(nil), cfg.BlockedOrigins...),
		callbacks:      cfg.Callbacks,
	}

	linuxHostsMu.Lock()
	linuxHosts[hostID] = h
	linuxHostsMu.Unlock()

	cDataDir := C.CString(dataDir)
	cCacheDir := C.CString(cacheDir)
	defer C.free(unsafe.Pointer(cDataDir))
	defer C.free(unsafe.Pointer(cCacheDir))

	ptr := C.iw_linux_host_create(
		C.uintptr_t(hostID),
		cfg.PreviewNativeWindow,
		cfg.MainNativeWindow,
		cDataDir,
		cCacheDir,
		C.int(cfg.TopInsetDIP),
		C.bool(cfg.DarkAppearance),
		C.bool(cfg.DevToolsEnabled),
	)
	if ptr == nil {
		linuxHostsMu.Lock()
		delete(linuxHosts, hostID)
		linuxHostsMu.Unlock()
		return nil, errors.New("failed to initialize linux GTK4/WebKitGTK host")
	}
	h.ptr = ptr
	return h, nil
}

func lookupLinuxHost(hostID uintptr) *linuxHost {
	linuxHostsMu.RLock()
	h := linuxHosts[hostID]
	linuxHostsMu.RUnlock()
	return h
}

func (h *linuxHost) SyncBoundsToParent(_ unsafe.Pointer, _, _, _ int) (bool, error) {
	// Linux 端尺寸与 X11 坐标由上层 Wails SetSize/SetPosition 统一处理，Wayland 由 transient_for 居中。
	return false, nil
}

func (h *linuxHost) SetPinned(pinned bool, mainNativeWindow unsafe.Pointer) error {
	if h.ptr != nil {
		C.iw_linux_host_set_pinned(h.ptr, C.bool(pinned), mainNativeWindow)
	}
	return nil
}

func (h *linuxHost) SetTopInset(topInsetDIP int) error {
	if h.ptr != nil {
		C.iw_linux_host_set_top_inset(h.ptr, C.int(topInsetDIP))
	}
	return nil
}

func (h *linuxHost) SetDarkAppearance(dark bool) error {
	if h.ptr != nil {
		C.iw_linux_host_set_dark_appearance(h.ptr, C.bool(dark))
	}
	return nil
}

func (h *linuxHost) SetContentVisible(visible bool) error {
	if h.ptr != nil {
		C.iw_linux_host_set_content_visible(h.ptr, C.bool(visible))
	}
	return nil
}

func (h *linuxHost) CreateTab(tabID, initialURL string) error {
	if h.ptr == nil {
		return errors.New("linux host is destroyed")
	}
	cTab := C.CString(tabID)
	cURL := C.CString(initialURL)
	defer C.free(unsafe.Pointer(cTab))
	defer C.free(unsafe.Pointer(cURL))
	if !bool(C.iw_linux_host_create_tab(h.ptr, cTab, cURL)) {
		return errors.New("failed to create linux WebKitWebView tab")
	}
	return nil
}

func (h *linuxHost) ActivateTab(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_activate_tab(h.ptr, cTab)
	return nil
}

func (h *linuxHost) CloseTab(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_close_tab(h.ptr, cTab)
	return nil
}

func (h *linuxHost) CloseAllTabs() error {
	if h.ptr != nil {
		C.iw_linux_host_close_all_tabs(h.ptr)
	}
	return nil
}

func (h *linuxHost) Navigate(tabID, targetURL string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	cURL := C.CString(targetURL)
	defer C.free(unsafe.Pointer(cTab))
	defer C.free(unsafe.Pointer(cURL))
	C.iw_linux_host_navigate(h.ptr, cTab, cURL)
	return nil
}

func (h *linuxHost) GoBack(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_go_back(h.ptr, cTab)
	return nil
}

func (h *linuxHost) GoForward(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_go_forward(h.ptr, cTab)
	return nil
}

func (h *linuxHost) Reload(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_reload(h.ptr, cTab)
	return nil
}

func (h *linuxHost) Stop(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_stop(h.ptr, cTab)
	return nil
}

func (h *linuxHost) AdjustZoom(tabID string, delta int) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_linux_host_adjust_zoom(h.ptr, cTab, C.int(delta))
	return nil
}

func (h *linuxHost) Destroy() error {
	linuxHostsMu.Lock()
	delete(linuxHosts, h.id)
	linuxHostsMu.Unlock()
	if h.ptr != nil {
		C.iw_linux_host_destroy(h.ptr)
		h.ptr = nil
	}
	return nil
}

//export goLinuxIsAllowedURL
func goLinuxIsAllowedURL(hostID C.uintptr_t, rawURL *C.char, allowAboutBlank C.bool) C.bool {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || rawURL == nil {
		return C.bool(false)
	}
	return C.bool(IsAllowedNavigationURL(C.GoString(rawURL), bool(allowAboutBlank), h.blockedOrigins...))
}

//export goLinuxOnNavigationChanged
func goLinuxOnNavigationChanged(hostID C.uintptr_t, tabID, rawURL *C.char, isSecure, canGoBack, canGoForward C.bool) {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnNavigationChanged == nil {
		return
	}
	tid := C.GoString(tabID)
	urlStr := C.GoString(rawURL)
	sec := bool(isSecure)
	back := bool(canGoBack)
	fwd := bool(canGoForward)
	go h.callbacks.OnNavigationChanged(tid, urlStr, sec, back, fwd)
}

//export goLinuxOnTitleChanged
func goLinuxOnTitleChanged(hostID C.uintptr_t, tabID, title *C.char) {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnTitleChanged == nil {
		return
	}
	tid := C.GoString(tabID)
	t := C.GoString(title)
	go h.callbacks.OnTitleChanged(tid, t)
}

//export goLinuxOnProgressChanged
func goLinuxOnProgressChanged(hostID C.uintptr_t, tabID *C.char, progress C.double, loading C.bool) {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnProgressChanged == nil {
		return
	}
	tid := C.GoString(tabID)
	p := float64(progress)
	l := bool(loading)
	go h.callbacks.OnProgressChanged(tid, p, l)
}

//export goLinuxOnLoadError
func goLinuxOnLoadError(hostID C.uintptr_t, tabID *C.char, code C.int, message, failedURL *C.char, recoverable C.bool) {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnLoadError == nil {
		return
	}
	tid := C.GoString(tabID)
	tabErr := TabError{
		Code:        int(code),
		Message:     C.GoString(message),
		FailedURL:   C.GoString(failedURL),
		Recoverable: bool(recoverable),
	}
	go h.callbacks.OnLoadError(tid, tabErr)
}

//export goLinuxAllocPopupTabID
func goLinuxAllocPopupTabID(hostID C.uintptr_t, sourceTabID, targetURL *C.char) *C.char {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnNewTabRequested == nil {
		return nil
	}
	src := C.GoString(sourceTabID)
	urlStr := C.GoString(targetURL)
	var allocated string
	h.callbacks.OnNewTabRequested(src, urlStr, func(newTabID string) {
		allocated = newTabID
	})
	if allocated == "" {
		return nil
	}
	return C.CString(allocated)
}

//export goLinuxOnDownloadBlocked
func goLinuxOnDownloadBlocked(hostID C.uintptr_t, tabID, targetURL, filename *C.char) {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnDownloadBlocked == nil {
		return
	}
	tid := C.GoString(tabID)
	urlStr := C.GoString(targetURL)
	name := C.GoString(filename)
	go h.callbacks.OnDownloadBlocked(tid, urlStr, name)
}

//export goLinuxOnShortcut
func goLinuxOnShortcut(hostID C.uintptr_t, action *C.char) {
	h := lookupLinuxHost(uintptr(hostID))
	if h == nil || h.callbacks.OnShortcut == nil {
		return
	}
	act := ShortcutAction(C.GoString(action))
	go h.callbacks.OnShortcut(act)
}
