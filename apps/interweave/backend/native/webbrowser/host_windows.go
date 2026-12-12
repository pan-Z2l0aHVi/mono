//go:build windows

package webbrowser

import (
	"errors"
	"path/filepath"
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	wsChild        = 0x40000000
	wsVisible      = 0x10000000
	wsClipChildren = 0x02000000
	wsClipSiblings = 0x04000000

	swHide = 0
	swShow = 5

	hwndTop = 0

	swpNoSize     = 0x0001
	swpNoMove     = 0x0002
	swpNoZOrder   = 0x0004
	swpNoActivate = 0x0010

	wmSize       = 0x0005
	wmActivate   = 0x0006
	wmDPIChanged = 0x02E0

	monitorDefaultToNearest = 2

	vkControl = 0x11
	vkShift   = 0x10
	vkMenu    = 0x12 // Alt
	vkTab     = 0x09
	vkEscape  = 0x1B
	vkLeft    = 0x25
	vkRight   = 0x27
	vkF5      = 0x74
	vkOemPlus = 0xBB
	vkOemMin  = 0xBD
	vkAdd     = 0x6B
	vkSub     = 0x6D
	vkKey0    = 0x30
	vkKeyL    = 0x4C
	vkKeyR    = 0x52
	vkKeyW    = 0x57

	wv2KeyDown    = 0
	wv2SysKeyDown = 2

	wv2WebErrorOperationCanceled = 14
)

var (
	modUser32   = windows.NewLazySystemDLL("user32.dll")
	modComctl32 = windows.NewLazySystemDLL("comctl32.dll")
	modKernel32 = windows.NewLazySystemDLL("kernel32.dll")

	procCreateWindowExW      = modUser32.NewProc("CreateWindowExW")
	procDestroyWindow        = modUser32.NewProc("DestroyWindow")
	procShowWindow           = modUser32.NewProc("ShowWindow")
	procSetWindowPos         = modUser32.NewProc("SetWindowPos")
	procGetClientRect        = modUser32.NewProc("GetClientRect")
	procGetWindowRect        = modUser32.NewProc("GetWindowRect")
	procIsZoomed             = modUser32.NewProc("IsZoomed")
	procGetDpiForWindow      = modUser32.NewProc("GetDpiForWindow")
	procMonitorFromWindow    = modUser32.NewProc("MonitorFromWindow")
	procGetMonitorInfoW      = modUser32.NewProc("GetMonitorInfoW")
	procGetKeyState          = modUser32.NewProc("GetKeyState")
	procSetWindowSubclass    = modComctl32.NewProc("SetWindowSubclass")
	procRemoveWindowSubclass = modComctl32.NewProc("RemoveWindowSubclass")
	procDefSubclassProc      = modComctl32.NewProc("DefSubclassProc")
	procGetModuleHandleW     = modKernel32.NewProc("GetModuleHandleW")
	procMulDiv               = modKernel32.NewProc("MulDiv")
)

type monitorInfo struct {
	CbSize    uint32
	RcMonitor w32Rect
	RcWork    w32Rect
	DwFlags   uint32
}

type winTab struct {
	id         string
	controller *iCoreWebView2Controller
	webview    *iCoreWebView2
	pendingURL string
	handlers   []*comCallbackObj
}

var (
	winSubclassMu   sync.RWMutex
	winSubclassMap  = map[uintptr]*windowsHost{}
	winSubclassSeq  atomic.Uintptr
	winSubclassProc = syscall.NewCallback(windowsParentSubclassProc)
)

type windowsHost struct {
	subclassID     uintptr
	parentHWND     uintptr
	containerHWND  uintptr
	topInsetDIP    int
	darkAppearance bool
	contentVisible bool
	blockedOrigins []string
	callbacks      HostCallbacks

	env        *iCoreWebView2Environment
	envReady   bool
	envHandler *comCallbackObj

	activeTabID string
	tabs        map[string]*winTab
	pendingTabs []pendingWinTab
}

type pendingWinTab struct {
	tabID      string
	initialURL string
}

func newPlatformHost(cfg HostConfig) (Host, error) {
	if cfg.PreviewNativeWindow == nil {
		return nil, errors.New("windows web browser host requires preview HWND")
	}
	parentHWND := uintptr(cfg.PreviewNativeWindow)
	staticClass, _ := windows.UTF16PtrFromString("STATIC")
	emptyText, _ := windows.UTF16PtrFromString("")
	hInstance, _, _ := procGetModuleHandleW.Call(0)

	containerHWND, _, createErr := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(staticClass)),
		uintptr(unsafe.Pointer(emptyText)),
		wsChild|wsVisible|wsClipChildren|wsClipSiblings,
		0, 0, 100, 100,
		parentHWND,
		0,
		hInstance,
		0,
	)
	if containerHWND == 0 {
		return nil, createErr
	}

	h := &windowsHost{
		subclassID:     winSubclassSeq.Add(1),
		parentHWND:     parentHWND,
		containerHWND:  containerHWND,
		topInsetDIP:    cfg.TopInsetDIP,
		darkAppearance: cfg.DarkAppearance,
		contentVisible: true,
		blockedOrigins: append([]string(nil), cfg.BlockedOrigins...),
		callbacks:      cfg.Callbacks,
		tabs:           make(map[string]*winTab),
	}

	winSubclassMu.Lock()
	winSubclassMap[h.subclassID] = h
	winSubclassMu.Unlock()

	procSetWindowSubclass.Call(parentHWND, winSubclassProc, h.subclassID, h.subclassID)
	h.layoutContainer()

	userDataDir := filepath.Join(cfg.StorageDir, "web-preview-webview2")
	h.envHandler = newCOMCallback(func(hr uintptr, envPtr uintptr) uintptr {
		if hr != 0 || envPtr == 0 {
			return 0
		}
		h.env = (*iCoreWebView2Environment)(ptrFromUintptr(envPtr))
		h.env.AddRef()
		h.envReady = true
		pending := h.pendingTabs
		h.pendingTabs = nil
		for _, p := range pending {
			_ = h.createControllerForTab(p.tabID, p.initialURL)
		}
		return 0
	})

	if err := createWebView2Environment(userDataDir, h.envHandler.Ptr()); err != nil {
		h.Destroy()
		return nil, err
	}
	return h, nil
}

func windowsParentSubclassProc(hwnd, msg, wParam, lParam, uIdSubclass, _ uintptr) uintptr {
	if msg == wmSize || msg == wmDPIChanged || msg == wmActivate {
		winSubclassMu.RLock()
		h := winSubclassMap[uIdSubclass]
		winSubclassMu.RUnlock()
		if h != nil {
			h.layoutContainer()
		}
	}
	ret, _, _ := procDefSubclassProc.Call(hwnd, msg, wParam, lParam)
	return ret
}

func (h *windowsHost) currentDPI() int32 {
	if procGetDpiForWindow.Find() == nil && h.parentHWND != 0 {
		dpi, _, _ := procGetDpiForWindow.Call(h.parentHWND)
		if dpi > 0 {
			return int32(dpi)
		}
	}
	return 96
}

func mulDiv(n, num, den int32) int32 {
	r, _, _ := procMulDiv.Call(uintptr(n), uintptr(num), uintptr(den))
	return int32(r)
}

// layoutContainer 保持顶部 70 DIP 留给 Chrome 顶栏，且在非最大化态下为 Frameless 窗口
// 左/右/底三边保留 4 DIP 缩放区，防止子 WebView2 吞掉 WM_NCHITTEST 缩放边框，同时用 HWND_TOP 锁定 Z-order。
func (h *windowsHost) layoutContainer() {
	if h.parentHWND == 0 || h.containerHWND == 0 {
		return
	}
	var rc w32Rect
	procGetClientRect.Call(h.parentHWND, uintptr(unsafe.Pointer(&rc)))
	dpi := h.currentDPI()
	topPx := mulDiv(int32(h.topInsetDIP), dpi, 96)

	zoomed, _, _ := procIsZoomed.Call(h.parentHWND)
	borderPx := int32(0)
	if zoomed == 0 {
		borderPx = mulDiv(4, dpi, 96)
	}

	x := borderPx
	y := topPx
	w := (rc.Right - rc.Left) - 2*borderPx
	ht := (rc.Bottom - rc.Top) - topPx - borderPx
	if w < 1 {
		w = 1
	}
	if ht < 1 {
		ht = 1
	}

	procSetWindowPos.Call(
		h.containerHWND,
		hwndTop,
		uintptr(x),
		uintptr(y),
		uintptr(w),
		uintptr(ht),
		swpNoActivate,
	)

	childRect := w32Rect{Left: 0, Top: 0, Right: w, Bottom: ht}
	if tab, ok := h.tabs[h.activeTabID]; ok && tab.controller != nil {
		_ = tab.controller.PutBounds(childRect)
		tab.controller.NotifyParentWindowPositionChanged()
	}
}

func (h *windowsHost) SyncBoundsToParent(mainNativeWindow unsafe.Pointer, insetDIP, minW, minH int) (bool, error) {
	if h.parentHWND == 0 || mainNativeWindow == nil {
		return false, nil
	}
	mainHWND := uintptr(mainNativeWindow)
	var mainRect w32Rect
	ok, _, _ := procGetWindowRect.Call(mainHWND, uintptr(unsafe.Pointer(&mainRect)))
	if ok == 0 {
		return false, nil
	}

	dpi := h.currentDPI()
	if procGetDpiForWindow.Find() == nil {
		if mDPI, _, _ := procGetDpiForWindow.Call(mainHWND); mDPI > 0 {
			dpi = int32(mDPI)
		}
	}

	insetPx := int(mulDiv(int32(insetDIP), dpi, 96))
	minWPx := int(mulDiv(int32(minW), dpi, 96))
	minHPx := int(mulDiv(int32(minH), dpi, 96))

	parentBounds := Bounds{
		X:      int(mainRect.Left),
		Y:      int(mainRect.Top),
		Width:  int(mainRect.Right - mainRect.Left),
		Height: int(mainRect.Bottom - mainRect.Top),
	}

	var workArea *Bounds
	hMon, _, _ := procMonitorFromWindow.Call(mainHWND, monitorDefaultToNearest)
	if hMon != 0 {
		mi := monitorInfo{CbSize: uint32(unsafe.Sizeof(monitorInfo{}))}
		if res, _, _ := procGetMonitorInfoW.Call(hMon, uintptr(unsafe.Pointer(&mi))); res != 0 {
			workArea = &Bounds{
				X:      int(mi.RcWork.Left),
				Y:      int(mi.RcWork.Top),
				Width:  int(mi.RcWork.Right - mi.RcWork.Left),
				Height: int(mi.RcWork.Bottom - mi.RcWork.Top),
			}
		}
	}

	target, positioned := ComputeCenteredBounds(parentBounds, workArea, insetPx, minWPx, minHPx)
	if !positioned {
		return false, nil
	}

	procSetWindowPos.Call(
		h.parentHWND,
		0,
		uintptr(target.X),
		uintptr(target.Y),
		uintptr(target.Width),
		uintptr(target.Height),
		swpNoZOrder|swpNoActivate,
	)
	h.layoutContainer()
	return true, nil
}

func (h *windowsHost) SetPinned(_ bool, _ unsafe.Pointer) error {
	// Windows Pin 仅豁免自动关闭，不修改 HWND_TOPMOST。
	return nil
}

func (h *windowsHost) backgroundColor() wv2Color {
	if h.darkAppearance {
		return wv2Color{A: 255, R: 23, G: 23, B: 26}
	}
	return wv2Color{A: 255, R: 252, G: 252, B: 253}
}

func (h *windowsHost) SetDarkAppearance(dark bool) error {
	h.darkAppearance = dark
	col := h.backgroundColor()
	for _, tab := range h.tabs {
		if tab.controller != nil {
			tab.controller.SetDefaultBackgroundColor(col)
		}
	}
	return nil
}

func (h *windowsHost) SetContentVisible(visible bool) error {
	h.contentVisible = visible
	if h.containerHWND != 0 {
		cmd := uintptr(swHide)
		if visible {
			cmd = swShow
		}
		procShowWindow.Call(h.containerHWND, cmd)
	}
	if tab, ok := h.tabs[h.activeTabID]; ok && tab.controller != nil {
		_ = tab.controller.PutIsVisible(visible)
	}
	return nil
}

func (h *windowsHost) CreateTab(tabID, initialURL string) error {
	if tabID == "" {
		return errors.New("empty tab id")
	}
	_ = h.CloseTab(tabID)
	h.tabs[tabID] = &winTab{id: tabID, pendingURL: initialURL}
	if !h.envReady || h.env == nil {
		h.pendingTabs = append(h.pendingTabs, pendingWinTab{tabID: tabID, initialURL: initialURL})
		return nil
	}
	return h.createControllerForTab(tabID, initialURL)
}

func (h *windowsHost) createControllerForTab(tabID, initialURL string) error {
	tab, ok := h.tabs[tabID]
	if !ok || h.env == nil {
		return nil
	}
	completed := newCOMCallback(func(hr uintptr, ctrlPtr uintptr) uintptr {
		if hr != 0 || ctrlPtr == 0 {
			return 0
		}
		ctrl := (*iCoreWebView2Controller)(ptrFromUintptr(ctrlPtr))
		ctrl.AddRef()
		h.attachControllerToTab(tab, ctrl, initialURL)
		return 0
	})
	tab.handlers = append(tab.handlers, completed)
	return h.env.CreateController(h.containerHWND, completed.Ptr())
}

func (h *windowsHost) attachControllerToTab(tab *winTab, ctrl *iCoreWebView2Controller, initialURL string) {
	if _, stillExists := h.tabs[tab.id]; !stillExists {
		ctrl.Close()
		ctrl.Release()
		return
	}
	wv, err := ctrl.GetCoreWebView2()
	if err != nil || wv == nil {
		ctrl.Close()
		ctrl.Release()
		return
	}

	tab.controller = ctrl
	tab.webview = wv
	ctrl.SetDefaultBackgroundColor(h.backgroundColor())
	h.wireTabEvents(tab)

	var rc w32Rect
	procGetClientRect.Call(h.containerHWND, uintptr(unsafe.Pointer(&rc)))
	_ = ctrl.PutBounds(rc)

	isActive := h.activeTabID == tab.id && h.contentVisible
	_ = ctrl.PutIsVisible(isActive)
	if isActive {
		ctrl.MoveFocus(0)
	}

	if initialURL != "" {
		_ = wv.Navigate(initialURL)
	}
}

func (h *windowsHost) wireTabEvents(tab *winTab) {
	wv := tab.webview
	ctrl := tab.controller

	add := func(fn func(arg1, arg2 uintptr) uintptr) uintptr {
		cb := newCOMCallback(fn)
		tab.handlers = append(tab.handlers, cb)
		return cb.Ptr()
	}

	wv.AddNavigationStarting(add(func(_sender, argsPtr uintptr) uintptr {
		args := (*iCoreWebView2NavigationStartingEventArgs)(ptrFromUintptr(argsPtr))
		uri := args.GetURI()
		if !IsAllowedNavigationURL(uri, true, h.blockedOrigins...) {
			args.PutCancel(true)
			return 0
		}
		if h.callbacks.OnProgressChanged != nil {
			go h.callbacks.OnProgressChanged(tab.id, 0.12, true)
		}
		return 0
	}))

	wv.AddContentLoading(add(func(_sender, _args uintptr) uintptr {
		if h.callbacks.OnProgressChanged != nil {
			go h.callbacks.OnProgressChanged(tab.id, 0.45, true)
		}
		return 0
	}))

	wv.AddDOMContentLoaded(add(func(_sender, _args uintptr) uintptr {
		if h.callbacks.OnProgressChanged != nil {
			go h.callbacks.OnProgressChanged(tab.id, 0.80, true)
		}
		return 0
	}))

	wv.AddNavigationCompleted(add(func(_sender, argsPtr uintptr) uintptr {
		args := (*iCoreWebView2NavigationCompletedEventArgs)(ptrFromUintptr(argsPtr))
		if args.GetIsSuccess() {
			if h.callbacks.OnProgressChanged != nil {
				go h.callbacks.OnProgressChanged(tab.id, 1.0, false)
			}
			h.emitNavState(tab)
			return 0
		}
		errCode := args.GetWebErrorStatus()
		if errCode == wv2WebErrorOperationCanceled {
			return 0
		}
		failedURL := wv.GetSource()
		if h.callbacks.OnLoadError != nil {
			go h.callbacks.OnLoadError(tab.id, TabError{
				Code:        int(errCode),
				Message:     "Failed to load page",
				FailedURL:   failedURL,
				Recoverable: true,
			})
		}
		return 0
	}))

	wv.AddSourceChanged(add(func(_sender, _args uintptr) uintptr {
		h.emitNavState(tab)
		return 0
	}))

	wv.AddHistoryChanged(add(func(_sender, _args uintptr) uintptr {
		h.emitNavState(tab)
		return 0
	}))

	wv.AddDocumentTitleChanged(add(func(_sender, _args uintptr) uintptr {
		title := wv.GetDocumentTitle()
		if h.callbacks.OnTitleChanged != nil {
			go h.callbacks.OnTitleChanged(tab.id, title)
		}
		return 0
	}))

	wv.AddProcessFailed(add(func(_sender, _args uintptr) uintptr {
		failedURL := wv.GetSource()
		if h.callbacks.OnLoadError != nil {
			go h.callbacks.OnLoadError(tab.id, TabError{
				Code:        -1,
				Message:     "Web content process failed",
				FailedURL:   failedURL,
				Recoverable: true,
			})
		}
		return 0
	}))

	wv.AddDownloadStarting(add(func(_sender, argsPtr uintptr) uintptr {
		args := (*iCoreWebView2DownloadStartingEventArgs)(ptrFromUintptr(argsPtr))
		args.PutCancel(true)
		args.PutHandled(true)
		filePath := args.GetResultFilePath()
		downloadURL := ""
		if op := args.GetDownloadOperation(); op != nil {
			downloadURL = op.GetURI()
			op.Release()
		}
		if downloadURL == "" {
			downloadURL = wv.GetSource()
		}
		if h.callbacks.OnDownloadBlocked != nil {
			go h.callbacks.OnDownloadBlocked(tab.id, downloadURL, filepath.Base(filePath))
		}
		return 0
	}))

	wv.AddNewWindowRequested(add(func(_sender, argsPtr uintptr) uintptr {
		args := (*iCoreWebView2NewWindowRequestedEventArgs)(ptrFromUintptr(argsPtr))
		uri := args.GetURI()
		if !IsAllowedNavigationURL(uri, true, h.blockedOrigins...) {
			args.PutHandled(true)
			return 0
		}
		if h.callbacks.OnNewTabRequested == nil || h.env == nil {
			args.PutHandled(true)
			return 0
		}

		var allocatedID string
		h.callbacks.OnNewTabRequested(tab.id, uri, func(newTabID string) {
			allocatedID = newTabID
		})
		if allocatedID == "" {
			args.PutHandled(true)
			return 0
		}

		deferral := args.GetDeferral()
		newTab := &winTab{id: allocatedID}
		h.tabs[allocatedID] = newTab
		h.activeTabID = allocatedID

		completed := newCOMCallback(func(hr uintptr, ctrlPtr uintptr) uintptr {
			defer func() {
				if deferral != nil {
					deferral.Complete()
				}
			}()
			if hr != 0 || ctrlPtr == 0 {
				args.PutHandled(true)
				return 0
			}
			ctrl := (*iCoreWebView2Controller)(ptrFromUintptr(ctrlPtr))
			ctrl.AddRef()
			h.attachControllerToTab(newTab, ctrl, "")
			if newTab.webview != nil {
				args.PutNewWindow(newTab.webview)
			}
			args.PutHandled(true)
			_ = h.ActivateTab(allocatedID)
			return 0
		})
		newTab.handlers = append(newTab.handlers, completed)
		if err := h.env.CreateController(h.containerHWND, completed.Ptr()); err != nil {
			args.PutHandled(true)
			if deferral != nil {
				deferral.Complete()
			}
		}
		return 0
	}))

	_, _ = ctrl.AddAcceleratorKeyPressed(add(func(_sender, argsPtr uintptr) uintptr {
		args := (*iCoreWebView2AcceleratorKeyPressedEventArgs)(ptrFromUintptr(argsPtr))
		kind := args.GetKeyEventKind()
		if kind != wv2KeyDown && kind != wv2SysKeyDown {
			return 0
		}
		if action, matched := mapWindowsShortcut(args.GetVirtualKey()); matched {
			args.PutHandled(true)
			if h.callbacks.OnShortcut != nil {
				go h.callbacks.OnShortcut(action)
			}
		}
		return 0
	}))
}

func (h *windowsHost) emitNavState(tab *winTab) {
	if tab.webview == nil || h.callbacks.OnNavigationChanged == nil {
		return
	}
	src := tab.webview.GetSource()
	isSecure := len(src) >= 8 && (src[:8] == "https://" || src[:8] == "HTTPS://")
	canBack := tab.webview.GetCanGoBack()
	canFwd := tab.webview.GetCanGoForward()
	go h.callbacks.OnNavigationChanged(tab.id, src, isSecure, canBack, canFwd)
}

func isKeyDown(vk uintptr) bool {
	state, _, _ := procGetKeyState.Call(vk)
	return (uint16(state) & 0x8000) != 0
}

func mapWindowsShortcut(vk uint32) (ShortcutAction, bool) {
	ctrl := isKeyDown(vkControl)
	shift := isKeyDown(vkShift)
	alt := isKeyDown(vkMenu)

	if vk == vkEscape && !ctrl && !alt && !shift {
		return ShortcutCloseWindow, true
	}
	if vk == vkF5 && !ctrl && !alt {
		return ShortcutReload, true
	}
	if alt && !ctrl && !shift {
		if vk == vkLeft {
			return ShortcutGoBack, true
		}
		if vk == vkRight {
			return ShortcutGoForward, true
		}
	}
	if ctrl && !alt {
		if shift && vk == vkTab {
			return ShortcutPrevTab, true
		}
		if !shift && vk == vkTab {
			return ShortcutNextTab, true
		}
		if vk == vkOemPlus || vk == vkAdd {
			return ShortcutZoomIn, true
		}
		if !shift {
			switch vk {
			case vkKeyW:
				return ShortcutCloseTab, true
			case vkKeyR:
				return ShortcutReload, true
			case vkKeyL:
				return ShortcutCopyURL, true
			case vkOemMin, vkSub:
				return ShortcutZoomOut, true
			case vkKey0:
				return ShortcutZoomReset, true
			}
		}
	}
	return "", false
}

func (h *windowsHost) ActivateTab(tabID string) error {
	h.activeTabID = tabID
	h.layoutContainer()
	for id, tab := range h.tabs {
		if tab.controller == nil {
			continue
		}
		active := id == tabID && h.contentVisible
		_ = tab.controller.PutIsVisible(active)
		if active {
			tab.controller.MoveFocus(0)
		}
	}
	return nil
}

func (h *windowsHost) CloseTab(tabID string) error {
	tab, ok := h.tabs[tabID]
	if !ok {
		return nil
	}
	delete(h.tabs, tabID)
	if tab.controller != nil {
		tab.controller.Close()
		tab.controller.Release()
		tab.controller = nil
	}
	if tab.webview != nil {
		tab.webview.Release()
		tab.webview = nil
	}
	for _, cb := range tab.handlers {
		cb.Release()
	}
	tab.handlers = nil
	if h.activeTabID == tabID {
		h.activeTabID = ""
	}
	return nil
}

func (h *windowsHost) CloseAllTabs() error {
	for id := range h.tabs {
		_ = h.CloseTab(id)
	}
	h.pendingTabs = nil
	return nil
}

func (h *windowsHost) Navigate(tabID, targetURL string) error {
	if tab, ok := h.tabs[tabID]; ok && tab.webview != nil {
		return tab.webview.Navigate(targetURL)
	}
	return nil
}

func (h *windowsHost) GoBack(tabID string) error {
	if tab, ok := h.tabs[tabID]; ok && tab.webview != nil && tab.webview.GetCanGoBack() {
		tab.webview.GoBack()
	}
	return nil
}

func (h *windowsHost) GoForward(tabID string) error {
	if tab, ok := h.tabs[tabID]; ok && tab.webview != nil && tab.webview.GetCanGoForward() {
		tab.webview.GoForward()
	}
	return nil
}

func (h *windowsHost) Reload(tabID string) error {
	if tab, ok := h.tabs[tabID]; ok && tab.webview != nil {
		tab.webview.Reload()
	}
	return nil
}

func (h *windowsHost) Stop(tabID string) error {
	if tab, ok := h.tabs[tabID]; ok && tab.webview != nil {
		tab.webview.Stop()
	}
	return nil
}

func (h *windowsHost) AdjustZoom(tabID string, delta int) error {
	tab, ok := h.tabs[tabID]
	if !ok || tab.controller == nil {
		return nil
	}
	cur, err := tab.controller.GetZoomFactor()
	if err != nil || cur <= 0 {
		cur = 1.0
	}
	next := 1.0
	if delta > 0 {
		next = cur + 0.1
		if next > 3.0 {
			next = 3.0
		}
	} else if delta < 0 {
		next = cur - 0.1
		if next < 0.5 {
			next = 0.5
		}
	}
	return tab.controller.PutZoomFactor(next)
}

func (h *windowsHost) Destroy() error {
	_ = h.CloseAllTabs()
	if h.parentHWND != 0 && h.subclassID != 0 {
		procRemoveWindowSubclass.Call(h.parentHWND, winSubclassProc, h.subclassID)
		winSubclassMu.Lock()
		delete(winSubclassMap, h.subclassID)
		winSubclassMu.Unlock()
		h.subclassID = 0
	}
	if h.containerHWND != 0 {
		procDestroyWindow.Call(h.containerHWND)
		h.containerHWND = 0
	}
	if h.env != nil {
		h.env.Release()
		h.env = nil
	}
	if h.envHandler != nil {
		h.envHandler.Release()
		h.envHandler = nil
	}
	return nil
}
