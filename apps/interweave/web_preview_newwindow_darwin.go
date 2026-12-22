//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework AppKit -framework WebKit -framework Foundation
#include <stdint.h>

void *iw_attach_web_preview_new_window_hook(void *nsWindowPtr, uintptr_t handle);
void iw_detach_web_preview_new_window_hook(void *token);
*/
import "C"

import (
	"runtime/cgo"
	"sync"
	"unsafe"
)

//export iwWebPreviewDarwinNewWindowRequested
func iwWebPreviewDarwinNewWindowRequested(rawHandle C.uintptr_t, rawURL *C.char) {
	if rawHandle == 0 || rawURL == nil {
		return
	}
	fn, ok := cgo.Handle(rawHandle).Value().(func(string))
	if !ok || fn == nil {
		return
	}
	fn(C.GoString(rawURL))
}

// attachWebPreviewNewWindowHook 必须在主线程调用，为 macOS WKWebView 挂载新窗口导航代理，
// 返回幂等清理函数（须在主线程调用）。
func attachWebPreviewNewWindowHook(nativeWin unsafe.Pointer, onNewWindow func(targetURL string)) func() {
	if nativeWin == nil || onNewWindow == nil {
		return func() {}
	}
	handle := cgo.NewHandle(onNewWindow)
	token := C.iw_attach_web_preview_new_window_hook(nativeWin, C.uintptr_t(handle))
	if token == nil {
		handle.Delete()
		return func() {}
	}
	var once sync.Once
	return func() {
		once.Do(func() {
			C.iw_detach_web_preview_new_window_hook(token)
			handle.Delete()
		})
	}
}
