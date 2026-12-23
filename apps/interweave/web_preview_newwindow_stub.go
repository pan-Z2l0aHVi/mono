//go:build !cgo || (!darwin && !linux)

package main

import "unsafe"

func attachWebPreviewNewWindowHook(_ unsafe.Pointer, _ func(targetURL string)) func() {
	return func() {}
}

func orderChildWebPreviewAboveSource(_, _ unsafe.Pointer) {}
