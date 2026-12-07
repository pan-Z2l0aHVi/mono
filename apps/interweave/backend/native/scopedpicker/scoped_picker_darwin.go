//go:build darwin

package scopedpicker

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation
#include <stdint.h>
#include <stdlib.h>

void iw_present_scoped_open_panel(
    void *parentWindow,
    const char *rootPath,
    const char *title,
    const char *message,
    const char *invalidMessage,
    int canChooseFiles,
    int canChooseDirs,
    uintptr_t handle
);
*/
import "C"

import (
	"runtime/cgo"
	"unsafe"
)

//export iwScopedOpenPanelDone
func iwScopedOpenPanelDone(rawHandle C.uintptr_t, paths **C.char, count C.int) {
	handle := cgo.Handle(rawHandle)
	ch, ok := handle.Value().(chan ScopedPickerResult)
	handle.Delete()
	if !ok || ch == nil {
		return
	}
	var result ScopedPickerResult
	if count > 0 && paths != nil {
		slice := unsafe.Slice(paths, int(count))
		result.Paths = make([]string, 0, len(slice))
		for _, p := range slice {
			if p != nil {
				result.Paths = append(result.Paths, C.GoString(p))
			}
		}
	}
	ch <- result
	close(ch)
}

// StartScopedOpenPanelSheet 必须在主线程调用，在给定父窗口上打开受限于根目录的 NSOpenPanel。
func StartScopedOpenPanelSheet(parentWindow unsafe.Pointer, opts ScopedPickerOptions) (<-chan ScopedPickerResult, error) {
	resolvedRoot, err := ResolvePickerRoot(opts.RootPath)
	if err != nil {
		return nil, err
	}
	canFiles, canDirs := ResolveScopedPickerMode(opts.Mode)

	ch := make(chan ScopedPickerResult, 1)
	handle := cgo.NewHandle(ch)

	cRoot := C.CString(resolvedRoot)
	cTitle := C.CString(opts.Title)
	cMsg := C.CString(opts.Message)
	cInvalid := C.CString(opts.InvalidMessage)
	defer func() {
		C.free(unsafe.Pointer(cRoot))
		C.free(unsafe.Pointer(cTitle))
		C.free(unsafe.Pointer(cMsg))
		C.free(unsafe.Pointer(cInvalid))
	}()

	cFiles := C.int(0)
	if canFiles {
		cFiles = 1
	}
	cDirs := C.int(0)
	if canDirs {
		cDirs = 1
	}

	C.iw_present_scoped_open_panel(
		parentWindow,
		cRoot,
		cTitle,
		cMsg,
		cInvalid,
		cFiles,
		cDirs,
		C.uintptr_t(handle),
	)
	return ch, nil
}
