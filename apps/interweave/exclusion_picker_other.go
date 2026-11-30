//go:build !darwin

package main

import (
	"context"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"

	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
)

func newSyncExclusionPicker(
	appPtr *atomic.Pointer[application.App],
	windowController *atomic.Pointer[mainWindowController],
) libraryService.ExclusionPathPicker {
	return func(ctx context.Context, req libraryService.ExclusionPickerRequest) ([]string, error) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		app := appPtr.Load()
		if app == nil {
			return []string{}, nil
		}
		canFiles, canDirs := nativeService.ResolveScopedPickerMode(req.Mode)
		dialog := app.Dialog.OpenFile().
			SetTitle(req.Title).
			SetDirectory(req.RootPath).
			CanChooseFiles(canFiles).
			CanChooseDirectories(canDirs).
			CanCreateDirectories(false)
		if ctrl := windowController.Load(); ctrl != nil {
			if win := ctrl.Window(); win != nil {
				dialog.AttachToWindow(win)
			}
		}
		paths, err := dialog.PromptForMultipleSelection()
		if err != nil {
			return nil, err
		}
		return paths, nil
	}
}
