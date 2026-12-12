//go:build windows && amd64

package webbrowser

import (
	"math"
	"syscall"
)

// callDoubleCOM 调用 HRESULT fn(this, double v)。
// 在 windows/amd64 上，Go runtime 的 asmstdcall 会把前 4 个整型参数槽镜像到 XMM0-XMM3，
// 因此按 IEEE-754 位模式传入即可满足 Win64 ABI（与 Wails v3 内部 doublecall 一致）。
//
//go:uintptrescapes
func callDoubleCOM(fn uintptr, this uintptr, v float64) uintptr {
	hr, _, _ := syscall.SyscallN(fn, this, uintptr(math.Float64bits(v)))
	return hr
}
