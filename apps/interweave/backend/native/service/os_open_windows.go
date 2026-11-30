//go:build windows

// cspell:ignore pidl coinit

package service

import (
	"context"
	"fmt"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	modShell32                     = windows.NewLazySystemDLL("shell32.dll")
	modOle32                       = windows.NewLazySystemDLL("ole32.dll")
	procShellExecuteW              = modShell32.NewProc("ShellExecuteW")
	procILCreateFromPathW          = modShell32.NewProc("ILCreateFromPathW")
	procILFree                     = modShell32.NewProc("ILFree")
	procSHOpenFolderAndSelectItems = modShell32.NewProc("SHOpenFolderAndSelectItems")
	procCoInitializeEx             = modOle32.NewProc("CoInitializeEx")
	procCoUninitialize             = modOle32.NewProc("CoUninitialize")
)

const (
	// COINIT_APARTMENTTHREADED (0x2) | COINIT_DISABLE_OLE1DDE (0x4)，符合微软 ShellExecuteW 文档建议。
	coinitSTADisableOLE1DDE = 0x2 | 0x4
	swShowNormal            = 1
)

func runOnSTACOM(ctx context.Context, fn func() error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		hr, _, _ := procCoInitializeEx.Call(0, coinitSTADisableOLE1DDE)
		// S_OK (0) 或 S_FALSE (1) 表示当前线程已初始化 STA COM，退出前须匹配 CoUninitialize。
		if hr == 0 || hr == 1 {
			defer procCoUninitialize.Call()
		}
		done <- fn()
	}()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

func openExternalPlatform(ctx context.Context, target string) error {
	verbPtr, err := syscall.UTF16PtrFromString("open")
	if err != nil {
		return err
	}
	targetPtr, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return err
	}
	return runOnSTACOM(ctx, func() error {
		// ShellExecuteW 返回值 > 32 表示成功，绕开 rundll32 命令行解析与注入面。
		ret, _, callErr := procShellExecuteW.Call(
			0,
			uintptr(unsafe.Pointer(verbPtr)),
			uintptr(unsafe.Pointer(targetPtr)),
			0,
			0,
			swShowNormal,
		)
		if ret <= 32 {
			if errno, ok := callErr.(syscall.Errno); ok && errno == 0 {
				return fmt.Errorf("ShellExecuteW failed (code %d)", ret)
			}
			if callErr != nil {
				return fmt.Errorf("ShellExecuteW failed (code %d): %w", ret, callErr)
			}
			return fmt.Errorf("ShellExecuteW failed (code %d)", ret)
		}
		return nil
	})
}

func showInFileManagerPlatform(ctx context.Context, filePath string) error {
	pathPtr, err := syscall.UTF16PtrFromString(filePath)
	if err != nil {
		return err
	}
	return runOnSTACOM(ctx, func() error {
		pidl, _, _ := procILCreateFromPathW.Call(uintptr(unsafe.Pointer(pathPtr)))
		if pidl == 0 {
			return fmt.Errorf("ILCreateFromPathW failed for %q", filePath)
		}
		defer procILFree.Call(pidl)

		hr, _, _ := procSHOpenFolderAndSelectItems.Call(pidl, 0, 0, 0)
		if int32(hr) < 0 {
			return fmt.Errorf("SHOpenFolderAndSelectItems failed (HRESULT 0x%08x)", uint32(hr))
		}
		return nil
	})
}
