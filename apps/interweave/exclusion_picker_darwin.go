//go:build darwin

package main

import (
	"context"
	"sync/atomic"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"

	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
)

func newSyncExclusionPicker(
	_ *atomic.Pointer[application.App],
	windowController *atomic.Pointer[mainWindowController],
) libraryService.ExclusionPathPicker {
	return func(ctx context.Context, req libraryService.ExclusionPickerRequest) ([]string, error) {
		var (
			ch       <-chan nativeService.ScopedPickerResult
			startErr error
		)
		application.InvokeSync(func() {
			var parent unsafe.Pointer
			if ctrl := windowController.Load(); ctrl != nil {
				if win := ctrl.Window(); win != nil {
					parent = win.NativeWindow()
				}
			}
			ch, startErr = nativeService.StartScopedOpenPanelSheet(parent, nativeService.ScopedPickerOptions{
				RootPath:       req.RootPath,
				Title:          req.Title,
				InvalidMessage: req.InvalidMessage,
				Mode:           req.Mode,
			})
		})
		if startErr != nil {
			return nil, startErr
		}
		select {
		case res := <-ch:
			if res.Err != nil {
				return nil, res.Err
			}
			return res.Paths, nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}
