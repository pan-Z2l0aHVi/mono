//go:build windows

package webbrowser

import (
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	modOle32       = windows.NewLazySystemDLL("ole32.dll")
	procCoTaskFree = modOle32.NewProc("CoTaskMemFree")
)

// ptrFromUintptr converts a foreign COM pointer passed as uintptr by syscall.NewCallback
// into unsafe.Pointer without triggering go vet's unsafeptr check.
func ptrFromUintptr(p uintptr) unsafe.Pointer {
	return *(*unsafe.Pointer)(unsafe.Pointer(&p))
}

type comProc uintptr

func (p comProc) Call(args ...uintptr) (uintptr, uintptr, syscall.Errno) {
	return syscall.SyscallN(uintptr(p), args...)
}

type iUnknownVtbl struct {
	QueryInterface comProc
	AddRef         comProc
	Release        comProc
}

type comGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

var (
	iidICoreWebView2Controller2 = comGUID{0xc979903e, 0xd4ca, 0x4228, [8]byte{0x92, 0xeb, 0x47, 0xee, 0x3f, 0xa9, 0x6e, 0xab}}
	iidICoreWebView2_2          = comGUID{0x9e8f0cf8, 0xe670, 0x4b5e, [8]byte{0xb2, 0xbc, 0x73, 0xe0, 0x61, 0xe3, 0x18, 0x4c}}
	iidICoreWebView2_4          = comGUID{0x20d02d59, 0x6df2, 0x42dc, [8]byte{0xbd, 0x06, 0xf9, 0x8a, 0x69, 0x4b, 0x13, 0x02}}
)

type eventRegistrationToken struct {
	Value int64
}

type w32Rect struct {
	Left   int32
	Top    int32
	Right  int32
	Bottom int32
}

type wv2Color struct {
	A uint8
	R uint8
	G uint8
	B uint8
}

// ---------------------------------------------------------------------------
// ICoreWebView2Environment
// ---------------------------------------------------------------------------

type iCoreWebView2EnvironmentVtbl struct {
	iUnknownVtbl
	CreateCoreWebView2Controller     comProc
	CreateWebResourceResponse        comProc
	GetBrowserVersionString          comProc
	AddNewBrowserVersionAvailable    comProc
	RemoveNewBrowserVersionAvailable comProc
}

type iCoreWebView2Environment struct {
	Vtbl *iCoreWebView2EnvironmentVtbl
}

func (e *iCoreWebView2Environment) AddRef() {
	if e != nil {
		e.Vtbl.AddRef.Call(uintptr(unsafe.Pointer(e)))
	}
}

func (e *iCoreWebView2Environment) Release() {
	if e != nil {
		e.Vtbl.Release.Call(uintptr(unsafe.Pointer(e)))
	}
}

func (e *iCoreWebView2Environment) CreateController(parentHWND uintptr, handler uintptr) error {
	hr, _, _ := e.Vtbl.CreateCoreWebView2Controller.Call(
		uintptr(unsafe.Pointer(e)),
		parentHWND,
		handler,
	)
	if hr != 0 {
		return syscall.Errno(hr)
	}
	return nil
}

// ---------------------------------------------------------------------------
// ICoreWebView2Controller & ICoreWebView2Controller2
// ---------------------------------------------------------------------------

type iCoreWebView2ControllerVtbl struct {
	iUnknownVtbl
	GetIsVisible                      comProc
	PutIsVisible                      comProc
	GetBounds                         comProc
	PutBounds                         comProc
	GetZoomFactor                     comProc
	PutZoomFactor                     comProc
	AddZoomFactorChanged              comProc
	RemoveZoomFactorChanged           comProc
	SetBoundsAndZoomFactor            comProc
	MoveFocus                         comProc
	AddMoveFocusRequested             comProc
	RemoveMoveFocusRequested          comProc
	AddGotFocus                       comProc
	RemoveGotFocus                    comProc
	AddLostFocus                      comProc
	RemoveLostFocus                   comProc
	AddAcceleratorKeyPressed          comProc
	RemoveAcceleratorKeyPressed       comProc
	GetParentWindow                   comProc
	PutParentWindow                   comProc
	NotifyParentWindowPositionChanged comProc
	Close                             comProc
	GetCoreWebView2                   comProc
}

type iCoreWebView2Controller struct {
	Vtbl *iCoreWebView2ControllerVtbl
}

type iCoreWebView2Controller2Vtbl struct {
	iCoreWebView2ControllerVtbl
	GetDefaultBackgroundColor comProc
	PutDefaultBackgroundColor comProc
}

type iCoreWebView2Controller2 struct {
	Vtbl *iCoreWebView2Controller2Vtbl
}

func (c *iCoreWebView2Controller) AddRef() {
	if c != nil {
		c.Vtbl.AddRef.Call(uintptr(unsafe.Pointer(c)))
	}
}

func (c *iCoreWebView2Controller) Release() {
	if c != nil {
		c.Vtbl.Release.Call(uintptr(unsafe.Pointer(c)))
	}
}

func (c *iCoreWebView2Controller) PutIsVisible(visible bool) error {
	var v uintptr
	if visible {
		v = 1
	}
	hr, _, _ := c.Vtbl.PutIsVisible.Call(uintptr(unsafe.Pointer(c)), v)
	if hr != 0 {
		return syscall.Errno(hr)
	}
	return nil
}

func (c *iCoreWebView2Controller) PutBounds(rect w32Rect) error {
	hr, _, _ := c.Vtbl.PutBounds.Call(uintptr(unsafe.Pointer(c)), uintptr(unsafe.Pointer(&rect)))
	if hr != 0 {
		return syscall.Errno(hr)
	}
	return nil
}

func (c *iCoreWebView2Controller) GetZoomFactor() (float64, error) {
	var factor float64
	hr, _, _ := c.Vtbl.GetZoomFactor.Call(uintptr(unsafe.Pointer(c)), uintptr(unsafe.Pointer(&factor)))
	if hr != 0 {
		return 1.0, syscall.Errno(hr)
	}
	return factor, nil
}

func (c *iCoreWebView2Controller) PutZoomFactor(factor float64) error {
	hr := callDoubleCOM(uintptr(c.Vtbl.PutZoomFactor), uintptr(unsafe.Pointer(c)), factor)
	if hr != 0 {
		return syscall.Errno(hr)
	}
	return nil
}

func (c *iCoreWebView2Controller) MoveFocus(reason int32) {
	c.Vtbl.MoveFocus.Call(uintptr(unsafe.Pointer(c)), uintptr(reason))
}

func (c *iCoreWebView2Controller) NotifyParentWindowPositionChanged() {
	c.Vtbl.NotifyParentWindowPositionChanged.Call(uintptr(unsafe.Pointer(c)))
}

func (c *iCoreWebView2Controller) AddAcceleratorKeyPressed(handler uintptr) (eventRegistrationToken, error) {
	var token eventRegistrationToken
	hr, _, _ := c.Vtbl.AddAcceleratorKeyPressed.Call(uintptr(unsafe.Pointer(c)), handler, uintptr(unsafe.Pointer(&token)))
	if hr != 0 {
		return token, syscall.Errno(hr)
	}
	return token, nil
}

func (c *iCoreWebView2Controller) Close() {
	if c != nil {
		c.Vtbl.Close.Call(uintptr(unsafe.Pointer(c)))
	}
}

func (c *iCoreWebView2Controller) GetCoreWebView2() (*iCoreWebView2, error) {
	var wv *iCoreWebView2
	hr, _, _ := c.Vtbl.GetCoreWebView2.Call(uintptr(unsafe.Pointer(c)), uintptr(unsafe.Pointer(&wv)))
	if hr != 0 {
		return nil, syscall.Errno(hr)
	}
	return wv, nil
}

func (c *iCoreWebView2Controller) SetDefaultBackgroundColor(col wv2Color) {
	if c == nil {
		return
	}
	var c2 *iCoreWebView2Controller2
	hr, _, _ := c.Vtbl.QueryInterface.Call(
		uintptr(unsafe.Pointer(c)),
		uintptr(unsafe.Pointer(&iidICoreWebView2Controller2)),
		uintptr(unsafe.Pointer(&c2)),
	)
	if hr != 0 || c2 == nil {
		return
	}
	defer c2.Vtbl.Release.Call(uintptr(unsafe.Pointer(c2)))
	packed := *(*uint32)(unsafe.Pointer(&col))
	c2.Vtbl.PutDefaultBackgroundColor.Call(uintptr(unsafe.Pointer(c2)), uintptr(packed))
}

// ---------------------------------------------------------------------------
// ICoreWebView2 / ICoreWebView2_2 / ICoreWebView2_4
// ---------------------------------------------------------------------------

type iCoreWebView2Vtbl struct {
	iUnknownVtbl
	GetSettings                            comProc
	GetSource                              comProc
	Navigate                               comProc
	NavigateToString                       comProc
	AddNavigationStarting                  comProc
	RemoveNavigationStarting               comProc
	AddContentLoading                      comProc
	RemoveContentLoading                   comProc
	AddSourceChanged                       comProc
	RemoveSourceChanged                    comProc
	AddHistoryChanged                      comProc
	RemoveHistoryChanged                   comProc
	AddNavigationCompleted                 comProc
	RemoveNavigationCompleted              comProc
	AddFrameNavigationStarting             comProc
	RemoveFrameNavigationStarting          comProc
	AddFrameNavigationCompleted            comProc
	RemoveFrameNavigationCompleted         comProc
	AddScriptDialogOpening                 comProc
	RemoveScriptDialogOpening              comProc
	AddPermissionRequested                 comProc
	RemovePermissionRequested              comProc
	AddProcessFailed                       comProc
	RemoveProcessFailed                    comProc
	AddScriptToExecuteOnDocumentCreated    comProc
	RemoveScriptToExecuteOnDocumentCreated comProc
	ExecuteScript                          comProc
	CapturePreview                         comProc
	Reload                                 comProc
	PostWebMessageAsJson                   comProc
	PostWebMessageAsString                 comProc
	AddWebMessageReceived                  comProc
	RemoveWebMessageReceived               comProc
	CallDevToolsProtocolMethod             comProc
	GetBrowserProcessId                    comProc
	GetCanGoBack                           comProc
	GetCanGoForward                        comProc
	GoBack                                 comProc
	GoForward                              comProc
	GetDevToolsProtocolEventReceiver       comProc
	Stop                                   comProc
	AddNewWindowRequested                  comProc
	RemoveNewWindowRequested               comProc
	AddDocumentTitleChanged                comProc
	RemoveDocumentTitleChanged             comProc
	GetDocumentTitle                       comProc
	AddHostObjectToScript                  comProc
	RemoveHostObjectFromScript             comProc
	OpenDevToolsWindow                     comProc
	AddContainsFullScreenElementChanged    comProc
	RemoveContainsFullScreenElementChanged comProc
	GetContainsFullScreenElement           comProc
	AddWebResourceRequested                comProc
	RemoveWebResourceRequested             comProc
	AddWebResourceRequestedFilter          comProc
	RemoveWebResourceRequestedFilter       comProc
	AddWindowCloseRequested                comProc
	RemoveWindowCloseRequested             comProc
}

type iCoreWebView2 struct {
	Vtbl *iCoreWebView2Vtbl
}

type iCoreWebView2_2Vtbl struct {
	iCoreWebView2Vtbl
	AddWebResourceResponseReceived    comProc
	RemoveWebResourceResponseReceived comProc
	NavigateWithWebResourceRequest    comProc
	AddDOMContentLoaded               comProc
	RemoveDOMContentLoaded            comProc
	GetCookieManager                  comProc
	GetEnvironment                    comProc
}

type iCoreWebView2_2 struct {
	Vtbl *iCoreWebView2_2Vtbl
}

type iCoreWebView2_3Vtbl struct {
	iCoreWebView2_2Vtbl
	TrySuspend                          comProc
	Resume                              comProc
	GetIsSuspended                      comProc
	SetVirtualHostNameToFolderMapping   comProc
	ClearVirtualHostNameToFolderMapping comProc
}

type iCoreWebView2_4Vtbl struct {
	iCoreWebView2_3Vtbl
	AddFrameCreated        comProc
	RemoveFrameCreated     comProc
	AddDownloadStarting    comProc
	RemoveDownloadStarting comProc
}

type iCoreWebView2_4 struct {
	Vtbl *iCoreWebView2_4Vtbl
}

func (w *iCoreWebView2) Release() {
	if w != nil {
		w.Vtbl.Release.Call(uintptr(unsafe.Pointer(w)))
	}
}

func (w *iCoreWebView2) Navigate(uri string) error {
	p, err := windows.UTF16PtrFromString(uri)
	if err != nil {
		return err
	}
	hr, _, _ := w.Vtbl.Navigate.Call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(p)))
	if hr != 0 {
		return syscall.Errno(hr)
	}
	return nil
}

func (w *iCoreWebView2) GetSource() string {
	var p *uint16
	hr, _, _ := w.Vtbl.GetSource.Call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(&p)))
	if hr != 0 || p == nil {
		return ""
	}
	defer procCoTaskFree.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

func (w *iCoreWebView2) GetDocumentTitle() string {
	var p *uint16
	hr, _, _ := w.Vtbl.GetDocumentTitle.Call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(&p)))
	if hr != 0 || p == nil {
		return ""
	}
	defer procCoTaskFree.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

func (w *iCoreWebView2) GetCanGoBack() bool {
	var v int32
	hr, _, _ := w.Vtbl.GetCanGoBack.Call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(&v)))
	return hr == 0 && v != 0
}

func (w *iCoreWebView2) GetCanGoForward() bool {
	var v int32
	hr, _, _ := w.Vtbl.GetCanGoForward.Call(uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(&v)))
	return hr == 0 && v != 0
}

func (w *iCoreWebView2) GoBack()    { w.Vtbl.GoBack.Call(uintptr(unsafe.Pointer(w))) }
func (w *iCoreWebView2) GoForward() { w.Vtbl.GoForward.Call(uintptr(unsafe.Pointer(w))) }
func (w *iCoreWebView2) Reload()    { w.Vtbl.Reload.Call(uintptr(unsafe.Pointer(w))) }
func (w *iCoreWebView2) Stop()      { w.Vtbl.Stop.Call(uintptr(unsafe.Pointer(w))) }

func (w *iCoreWebView2) AddNavigationStarting(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddNavigationStarting.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddContentLoading(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddContentLoading.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddSourceChanged(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddSourceChanged.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddHistoryChanged(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddHistoryChanged.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddNavigationCompleted(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddNavigationCompleted.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddProcessFailed(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddProcessFailed.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddNewWindowRequested(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddNewWindowRequested.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddDocumentTitleChanged(h uintptr) {
	var tok eventRegistrationToken
	w.Vtbl.AddDocumentTitleChanged.Call(uintptr(unsafe.Pointer(w)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddDOMContentLoaded(h uintptr) {
	var w2 *iCoreWebView2_2
	hr, _, _ := w.Vtbl.QueryInterface.Call(
		uintptr(unsafe.Pointer(w)),
		uintptr(unsafe.Pointer(&iidICoreWebView2_2)),
		uintptr(unsafe.Pointer(&w2)),
	)
	if hr != 0 || w2 == nil {
		return
	}
	defer w2.Vtbl.Release.Call(uintptr(unsafe.Pointer(w2)))
	var tok eventRegistrationToken
	w2.Vtbl.AddDOMContentLoaded.Call(uintptr(unsafe.Pointer(w2)), h, uintptr(unsafe.Pointer(&tok)))
}

func (w *iCoreWebView2) AddDownloadStarting(h uintptr) {
	var w4 *iCoreWebView2_4
	hr, _, _ := w.Vtbl.QueryInterface.Call(
		uintptr(unsafe.Pointer(w)),
		uintptr(unsafe.Pointer(&iidICoreWebView2_4)),
		uintptr(unsafe.Pointer(&w4)),
	)
	if hr != 0 || w4 == nil {
		return
	}
	defer w4.Vtbl.Release.Call(uintptr(unsafe.Pointer(w4)))
	var tok eventRegistrationToken
	w4.Vtbl.AddDownloadStarting.Call(uintptr(unsafe.Pointer(w4)), h, uintptr(unsafe.Pointer(&tok)))
}

// ---------------------------------------------------------------------------
// Event Args interfaces
// ---------------------------------------------------------------------------

type iCoreWebView2NavigationStartingEventArgsVtbl struct {
	iUnknownVtbl
	GetUri             comProc
	GetIsUserInitiated comProc
	GetIsRedirected    comProc
	GetRequestHeaders  comProc
	GetCancel          comProc
	PutCancel          comProc
	GetNavigationId    comProc
}

type iCoreWebView2NavigationStartingEventArgs struct {
	Vtbl *iCoreWebView2NavigationStartingEventArgsVtbl
}

func (a *iCoreWebView2NavigationStartingEventArgs) GetURI() string {
	var p *uint16
	hr, _, _ := a.Vtbl.GetUri.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&p)))
	if hr != 0 || p == nil {
		return ""
	}
	defer procCoTaskFree.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

func (a *iCoreWebView2NavigationStartingEventArgs) PutCancel(cancel bool) {
	var v uintptr
	if cancel {
		v = 1
	}
	a.Vtbl.PutCancel.Call(uintptr(unsafe.Pointer(a)), v)
}

type iCoreWebView2NavigationCompletedEventArgsVtbl struct {
	iUnknownVtbl
	GetIsSuccess      comProc
	GetWebErrorStatus comProc
	GetNavigationId   comProc
}

type iCoreWebView2NavigationCompletedEventArgs struct {
	Vtbl *iCoreWebView2NavigationCompletedEventArgsVtbl
}

func (a *iCoreWebView2NavigationCompletedEventArgs) GetIsSuccess() bool {
	var v int32
	hr, _, _ := a.Vtbl.GetIsSuccess.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&v)))
	return hr == 0 && v != 0
}

func (a *iCoreWebView2NavigationCompletedEventArgs) GetWebErrorStatus() int32 {
	var status int32
	a.Vtbl.GetWebErrorStatus.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&status)))
	return status
}

type iCoreWebView2NewWindowRequestedEventArgsVtbl struct {
	iUnknownVtbl
	GetUri             comProc
	PutNewWindow       comProc
	GetNewWindow       comProc
	PutHandled         comProc
	GetHandled         comProc
	GetIsUserInitiated comProc
	GetDeferral        comProc
	GetWindowFeatures  comProc
}

type iCoreWebView2NewWindowRequestedEventArgs struct {
	Vtbl *iCoreWebView2NewWindowRequestedEventArgsVtbl
}

func (a *iCoreWebView2NewWindowRequestedEventArgs) GetURI() string {
	var p *uint16
	hr, _, _ := a.Vtbl.GetUri.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&p)))
	if hr != 0 || p == nil {
		return ""
	}
	defer procCoTaskFree.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

func (a *iCoreWebView2NewWindowRequestedEventArgs) PutNewWindow(wv *iCoreWebView2) {
	a.Vtbl.PutNewWindow.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(wv)))
}

func (a *iCoreWebView2NewWindowRequestedEventArgs) PutHandled(handled bool) {
	var v uintptr
	if handled {
		v = 1
	}
	a.Vtbl.PutHandled.Call(uintptr(unsafe.Pointer(a)), v)
}

func (a *iCoreWebView2NewWindowRequestedEventArgs) GetDeferral() *iCoreWebView2Deferral {
	var def *iCoreWebView2Deferral
	hr, _, _ := a.Vtbl.GetDeferral.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&def)))
	if hr != 0 {
		return nil
	}
	return def
}

type iCoreWebView2DeferralVtbl struct {
	iUnknownVtbl
	Complete comProc
}

type iCoreWebView2Deferral struct {
	Vtbl *iCoreWebView2DeferralVtbl
}

func (d *iCoreWebView2Deferral) Complete() {
	if d != nil {
		d.Vtbl.Complete.Call(uintptr(unsafe.Pointer(d)))
		d.Vtbl.Release.Call(uintptr(unsafe.Pointer(d)))
	}
}

type iCoreWebView2DownloadStartingEventArgsVtbl struct {
	iUnknownVtbl
	GetDownloadOperation comProc
	GetCancel            comProc
	PutCancel            comProc
	GetResultFilePath    comProc
	PutResultFilePath    comProc
	GetHandled           comProc
	PutHandled           comProc
	GetDeferral          comProc
}

type iCoreWebView2DownloadOperationVtbl struct {
	iUnknownVtbl
	AddBytesReceivedChanged       comProc
	RemoveBytesReceivedChanged    comProc
	AddEstimatedEndTimeChanged    comProc
	RemoveEstimatedEndTimeChanged comProc
	AddStateChanged               comProc
	RemoveStateChanged            comProc
	GetUri                        comProc
}

type iCoreWebView2DownloadOperation struct {
	Vtbl *iCoreWebView2DownloadOperationVtbl
}

func (o *iCoreWebView2DownloadOperation) GetURI() string {
	if o == nil {
		return ""
	}
	var p *uint16
	hr, _, _ := o.Vtbl.GetUri.Call(uintptr(unsafe.Pointer(o)), uintptr(unsafe.Pointer(&p)))
	if hr != 0 || p == nil {
		return ""
	}
	defer procCoTaskFree.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

func (o *iCoreWebView2DownloadOperation) Release() {
	if o != nil {
		o.Vtbl.Release.Call(uintptr(unsafe.Pointer(o)))
	}
}

type iCoreWebView2DownloadStartingEventArgs struct {
	Vtbl *iCoreWebView2DownloadStartingEventArgsVtbl
}

func (a *iCoreWebView2DownloadStartingEventArgs) GetDownloadOperation() *iCoreWebView2DownloadOperation {
	var op *iCoreWebView2DownloadOperation
	hr, _, _ := a.Vtbl.GetDownloadOperation.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&op)))
	if hr != 0 {
		return nil
	}
	return op
}

func (a *iCoreWebView2DownloadStartingEventArgs) PutCancel(cancel bool) {
	var v uintptr
	if cancel {
		v = 1
	}
	a.Vtbl.PutCancel.Call(uintptr(unsafe.Pointer(a)), v)
}

func (a *iCoreWebView2DownloadStartingEventArgs) PutHandled(handled bool) {
	var v uintptr
	if handled {
		v = 1
	}
	a.Vtbl.PutHandled.Call(uintptr(unsafe.Pointer(a)), v)
}

func (a *iCoreWebView2DownloadStartingEventArgs) GetResultFilePath() string {
	var p *uint16
	hr, _, _ := a.Vtbl.GetResultFilePath.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&p)))
	if hr != 0 || p == nil {
		return ""
	}
	defer procCoTaskFree.Call(uintptr(unsafe.Pointer(p)))
	return windows.UTF16PtrToString(p)
}

type iCoreWebView2AcceleratorKeyPressedEventArgsVtbl struct {
	iUnknownVtbl
	GetKeyEventKind      comProc
	GetVirtualKey        comProc
	GetKeyEventLParam    comProc
	GetPhysicalKeyStatus comProc
	GetHandled           comProc
	PutHandled           comProc
}

type iCoreWebView2AcceleratorKeyPressedEventArgs struct {
	Vtbl *iCoreWebView2AcceleratorKeyPressedEventArgsVtbl
}

func (a *iCoreWebView2AcceleratorKeyPressedEventArgs) GetKeyEventKind() uint32 {
	var k uint32
	a.Vtbl.GetKeyEventKind.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&k)))
	return k
}

func (a *iCoreWebView2AcceleratorKeyPressedEventArgs) GetVirtualKey() uint32 {
	var vk uint32
	a.Vtbl.GetVirtualKey.Call(uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&vk)))
	return vk
}

func (a *iCoreWebView2AcceleratorKeyPressedEventArgs) PutHandled(handled bool) {
	var v uintptr
	if handled {
		v = 1
	}
	a.Vtbl.PutHandled.Call(uintptr(unsafe.Pointer(a)), v)
}

// ---------------------------------------------------------------------------
// Generic 2-argument COM callback handler (IUnknown + Invoke(arg1, arg2))
// ---------------------------------------------------------------------------

type comHandlerVtbl struct {
	QueryInterface uintptr
	AddRef         uintptr
	Release        uintptr
	Invoke         uintptr
}

type comCallbackObj struct {
	vtbl       *comHandlerVtbl
	id         uintptr
	refCnt     atomic.Int32
	goReleased atomic.Bool
}

type comHandlerEntry struct {
	obj *comCallbackObj
	fn  func(arg1, arg2 uintptr) uintptr
}

var (
	comHandlersMu sync.RWMutex
	comHandlers   = map[uintptr]comHandlerEntry{}
	comHandlerSeq atomic.Uintptr

	sharedHandlerVtbl = &comHandlerVtbl{
		QueryInterface: syscall.NewCallback(comHandlerQueryInterface),
		AddRef:         syscall.NewCallback(comHandlerAddRef),
		Release:        syscall.NewCallback(comHandlerRelease),
		Invoke:         syscall.NewCallback(comHandlerInvoke),
	}
)

func newCOMCallback(fn func(arg1, arg2 uintptr) uintptr) *comCallbackObj {
	id := comHandlerSeq.Add(1)
	obj := &comCallbackObj{
		vtbl: sharedHandlerVtbl,
		id:   id,
	}
	obj.refCnt.Store(1)
	comHandlersMu.Lock()
	comHandlers[id] = comHandlerEntry{obj: obj, fn: fn}
	comHandlersMu.Unlock()
	return obj
}

func (o *comCallbackObj) Ptr() uintptr {
	return uintptr(unsafe.Pointer(o))
}

// Release 释放 Go 侧持有的初始 COM 引用计数（幂等）；待 WebView2 同步或异步释放后条目自动从 comHandlers 移除。
func (o *comCallbackObj) Release() {
	if o == nil || !o.goReleased.CompareAndSwap(false, true) {
		return
	}
	comHandlerRelease(o.Ptr())
}

func comHandlerQueryInterface(this, _riid, ppv uintptr) uintptr {
	if ppv == 0 {
		return 0x80004003 // E_POINTER
	}
	*(*uintptr)(ptrFromUintptr(ppv)) = this
	comHandlerAddRef(this)
	return 0
}

func comHandlerAddRef(this uintptr) uintptr {
	obj := (*comCallbackObj)(ptrFromUintptr(this))
	return uintptr(obj.refCnt.Add(1))
}

func comHandlerRelease(this uintptr) uintptr {
	obj := (*comCallbackObj)(ptrFromUintptr(this))
	rem := obj.refCnt.Add(-1)
	if rem <= 0 {
		comHandlersMu.Lock()
		delete(comHandlers, obj.id)
		comHandlersMu.Unlock()
		return 0
	}
	return uintptr(rem)
}

func comHandlerInvoke(this, arg1, arg2 uintptr) uintptr {
	obj := (*comCallbackObj)(ptrFromUintptr(this))
	comHandlersMu.RLock()
	entry := comHandlers[obj.id]
	comHandlersMu.RUnlock()
	if entry.fn == nil {
		return 0
	}
	return entry.fn(arg1, arg2)
}
