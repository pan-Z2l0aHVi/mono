//go:build windows && arm64

package webbrowser

import "unsafe"

type doubleCOMCall struct {
	fn   uintptr
	this uintptr
	v    float64
	hr   uintptr
}

var callDoubleCOMABI0 uintptr

//go:linkname runtime_cgocall runtime.cgocall
func runtime_cgocall(fn uintptr, arg unsafe.Pointer) int32

// callDoubleCOM 在 windows/arm64 上通过 g0 栈跳板把 v 装入 D0（满足 ARM64 Windows ABI）。
//
//go:uintptrescapes
func callDoubleCOM(fn uintptr, this uintptr, v float64) uintptr {
	call := doubleCOMCall{fn: fn, this: this, v: v}
	runtime_cgocall(callDoubleCOMABI0, unsafe.Pointer(&call))
	return uintptr(uint32(call.hr))
}
