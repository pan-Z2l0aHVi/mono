//go:build darwin && cgo

package webbrowser

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework WebKit

#include <stdlib.h>
#include "host_darwin.h"
*/
import "C"

import (
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"unsafe"

	"github.com/google/uuid"
)

var (
	darwinHostSeq atomic.Uintptr
	darwinHostsMu sync.RWMutex
	darwinHosts   = map[uintptr]*darwinHost{}
)

type darwinHost struct {
	id             uintptr
	ptr            unsafe.Pointer
	blockedOrigins []string
	callbacks      HostCallbacks
}

func newPlatformHost(cfg HostConfig) (Host, error) {
	if cfg.PreviewNativeWindow == nil {
		return nil, errors.New("darwin web browser host requires preview NSWindow")
	}

	hostID := darwinHostSeq.Add(1)
	h := &darwinHost{
		id:             hostID,
		blockedOrigins: append([]string(nil), cfg.BlockedOrigins...),
		callbacks:      cfg.Callbacks,
	}

	darwinHostsMu.Lock()
	darwinHosts[hostID] = h
	darwinHostsMu.Unlock()

	scope := strings.TrimSpace(cfg.StorageScopeID)
	if scope == "" {
		scope = "com.greypan.interweave"
	}
	storeUUID := uuid.NewSHA1(uuid.NameSpaceDNS, []byte("interweave.webpreview."+scope)).String()
	cUUID := C.CString(storeUUID)
	defer C.free(unsafe.Pointer(cUUID))

	ptr := C.iw_wb_host_create(
		C.uintptr_t(hostID),
		cfg.PreviewNativeWindow,
		cUUID,
		C.int(cfg.TopInsetDIP),
		C.bool(cfg.DarkAppearance),
		C.bool(cfg.DevToolsEnabled),
	)
	if ptr == nil {
		darwinHostsMu.Lock()
		delete(darwinHosts, hostID)
		darwinHostsMu.Unlock()
		return nil, errors.New("failed to initialize darwin WKWebView host")
	}
	h.ptr = ptr
	return h, nil
}

func lookupDarwinHost(hostID uintptr) *darwinHost {
	darwinHostsMu.RLock()
	h := darwinHosts[hostID]
	darwinHostsMu.RUnlock()
	return h
}

func (h *darwinHost) SyncBoundsToParent(mainNativeWindow unsafe.Pointer, insetDIP, minW, minH int) (bool, error) {
	if h.ptr == nil || mainNativeWindow == nil {
		return false, nil
	}
	var px, py, pw, ph, vx, vy, vw, vh C.int
	var hasWorkArea C.bool
	if !bool(C.iw_wb_host_get_parent_bounds(mainNativeWindow, &px, &py, &pw, &ph, &vx, &vy, &vw, &vh, &hasWorkArea)) {
		return false, nil
	}
	parent := Bounds{X: int(px), Y: int(py), Width: int(pw), Height: int(ph)}
	var workArea *Bounds
	if bool(hasWorkArea) {
		wa := Bounds{X: int(vx), Y: int(vy), Width: int(vw), Height: int(vh)}
		workArea = &wa
	}
	target, ok := ComputeCenteredBounds(parent, workArea, insetDIP, minW, minH)
	if !ok {
		return false, nil
	}
	C.iw_wb_host_set_frame(h.ptr, C.int(target.X), C.int(target.Y), C.int(target.Width), C.int(target.Height))
	return true, nil
}

func (h *darwinHost) SetPinned(_ bool, _ unsafe.Pointer) error {
	// macOS Pin 仅豁免自动关闭，不修改窗口层级（NSNormalWindowLevel）。
	return nil
}

func (h *darwinHost) SetDarkAppearance(dark bool) error {
	if h.ptr != nil {
		C.iw_wb_host_set_dark_appearance(h.ptr, C.bool(dark))
	}
	return nil
}

func (h *darwinHost) SetContentVisible(visible bool) error {
	if h.ptr != nil {
		C.iw_wb_host_set_content_visible(h.ptr, C.bool(visible))
	}
	return nil
}

func (h *darwinHost) CreateTab(tabID, initialURL string) error {
	if h.ptr == nil {
		return errors.New("darwin host is destroyed")
	}
	cTab := C.CString(tabID)
	cURL := C.CString(initialURL)
	defer C.free(unsafe.Pointer(cTab))
	defer C.free(unsafe.Pointer(cURL))
	if !bool(C.iw_wb_host_create_tab(h.ptr, cTab, cURL)) {
		return errors.New("failed to create darwin WKWebView tab")
	}
	return nil
}

func (h *darwinHost) ActivateTab(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_activate_tab(h.ptr, cTab)
	return nil
}

func (h *darwinHost) CloseTab(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_close_tab(h.ptr, cTab)
	return nil
}

func (h *darwinHost) CloseAllTabs() error {
	if h.ptr != nil {
		C.iw_wb_host_close_all_tabs(h.ptr)
	}
	return nil
}

func (h *darwinHost) Navigate(tabID, targetURL string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	cURL := C.CString(targetURL)
	defer C.free(unsafe.Pointer(cTab))
	defer C.free(unsafe.Pointer(cURL))
	C.iw_wb_host_navigate(h.ptr, cTab, cURL)
	return nil
}

func (h *darwinHost) GoBack(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_go_back(h.ptr, cTab)
	return nil
}

func (h *darwinHost) GoForward(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_go_forward(h.ptr, cTab)
	return nil
}

func (h *darwinHost) Reload(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_reload(h.ptr, cTab)
	return nil
}

func (h *darwinHost) Stop(tabID string) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_stop(h.ptr, cTab)
	return nil
}

func (h *darwinHost) AdjustZoom(tabID string, delta int) error {
	if h.ptr == nil {
		return nil
	}
	cTab := C.CString(tabID)
	defer C.free(unsafe.Pointer(cTab))
	C.iw_wb_host_adjust_zoom(h.ptr, cTab, C.int(delta))
	return nil
}

func (h *darwinHost) Destroy() error {
	darwinHostsMu.Lock()
	delete(darwinHosts, h.id)
	darwinHostsMu.Unlock()
	if h.ptr != nil {
		C.iw_wb_host_destroy(h.ptr)
		h.ptr = nil
	}
	return nil
}

//export goDarwinIsAllowedURL
func goDarwinIsAllowedURL(hostID C.uintptr_t, rawURL *C.char, allowAboutBlank C.bool) C.bool {
	h := lookupDarwinHost(uintptr(hostID))
	if h == nil || rawURL == nil {
		return C.bool(false)
	}
	return C.bool(IsAllowedNavigationURL(C.GoString(rawURL), bool(allowAboutBlank), h.blockedOrigins...))
}

//export goDarwinOnNavigationChanged
func goDarwinOnNavigationChanged(hostID C.uintptr_t, tabID, rawURL *C.char, isSecure, canGoBack, canGoForward C.bool) {
	h := lookupDarwinHost(uintptr(hostID))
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

//export goDarwinOnTitleChanged
func goDarwinOnTitleChanged(hostID C.uintptr_t, tabID, title *C.char) {
	h := lookupDarwinHost(uintptr(hostID))
	if h == nil || h.callbacks.OnTitleChanged == nil {
		return
	}
	tid := C.GoString(tabID)
	t := C.GoString(title)
	go h.callbacks.OnTitleChanged(tid, t)
}

//export goDarwinOnProgressChanged
func goDarwinOnProgressChanged(hostID C.uintptr_t, tabID *C.char, progress C.double, loading C.bool) {
	h := lookupDarwinHost(uintptr(hostID))
	if h == nil || h.callbacks.OnProgressChanged == nil {
		return
	}
	tid := C.GoString(tabID)
	p := float64(progress)
	l := bool(loading)
	go h.callbacks.OnProgressChanged(tid, p, l)
}

//export goDarwinOnLoadError
func goDarwinOnLoadError(hostID C.uintptr_t, tabID *C.char, code C.int, message, failedURL *C.char, recoverable C.bool) {
	h := lookupDarwinHost(uintptr(hostID))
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

//export goDarwinAllocPopupTabID
func goDarwinAllocPopupTabID(hostID C.uintptr_t, sourceTabID, targetURL *C.char) *C.char {
	h := lookupDarwinHost(uintptr(hostID))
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

//export goDarwinOnDownloadBlocked
func goDarwinOnDownloadBlocked(hostID C.uintptr_t, tabID, targetURL, filename *C.char) {
	h := lookupDarwinHost(uintptr(hostID))
	if h == nil || h.callbacks.OnDownloadBlocked == nil {
		return
	}
	tid := C.GoString(tabID)
	urlStr := C.GoString(targetURL)
	name := C.GoString(filename)
	go h.callbacks.OnDownloadBlocked(tid, urlStr, name)
}

//export goDarwinOnShortcut
func goDarwinOnShortcut(hostID C.uintptr_t, action *C.char) {
	h := lookupDarwinHost(uintptr(hostID))
	if h == nil || h.callbacks.OnShortcut == nil {
		return
	}
	act := ShortcutAction(C.GoString(action))
	go h.callbacks.OnShortcut(act)
}
