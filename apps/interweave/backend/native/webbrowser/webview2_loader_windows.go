//go:build windows

package webbrowser

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const (
	edgeUpdateClientStateKey = `Software\Microsoft\EdgeUpdate\ClientState\`
)

var edgeChannelUUIDs = []string{
	"{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}", // Stable Evergreen Runtime
	"{2CD8A007-E189-409D-A2C8-9AF4EF3C72AA}", // Beta
	"{0D50BFEC-CD6A-4F9A-964C-C7416E3ACB10}", // Dev
	"{65C35B14-6C1D-4122-AC46-7148CC9D6497}", // Canary
}

func findInstalledWebView2DLL() (string, error) {
	for _, guid := range edgeChannelUUIDs {
		subKey := edgeUpdateClientStateKey + guid
		for _, root := range []registry.Key{registry.LOCAL_MACHINE, registry.CURRENT_USER} {
			if dllPath, ok := probeWebView2Registry(root, subKey); ok {
				return dllPath, nil
			}
		}
	}
	return "", errors.New("WebView2 Evergreen Runtime (EmbeddedBrowserWebView.dll) not found")
}

func probeWebView2Registry(root registry.Key, subKey string) (string, bool) {
	key, err := registry.OpenKey(root, subKey, registry.READ|registry.WOW64_32KEY)
	if err != nil {
		return "", false
	}
	defer key.Close()

	ebFolder, _, err := key.GetStringValue("EBWebView")
	if err != nil || ebFolder == "" {
		return "", false
	}
	archDir := "x64"
	switch runtime.GOARCH {
	case "arm64":
		archDir = "arm64"
	case "386":
		archDir = "x86"
	}
	candidate := filepath.Join(ebFolder, "EBWebView", archDir, "EmbeddedBrowserWebView.dll")
	if info, statErr := os.Stat(candidate); statErr == nil && !info.IsDir() {
		return candidate, true
	}
	return "", false
}

// createWebView2Environment 调用 Evergreen WebView2 Runtime 的 CreateWebViewEnvironmentWithOptionsInternal
// 在独立 userDataFolder 下创建隔离的 ICoreWebView2Environment。
func createWebView2Environment(userDataFolder string, completedHandler uintptr) error {
	dllPath, err := findInstalledWebView2DLL()
	if err != nil {
		return err
	}
	if mkErr := os.MkdirAll(userDataFolder, 0o755); mkErr != nil {
		return mkErr
	}

	dll := windows.NewLazyDLL(dllPath)
	proc := dll.NewProc("CreateWebViewEnvironmentWithOptionsInternal")
	if findErr := proc.Find(); findErr != nil {
		return findErr
	}

	userDataPtr, err := windows.UTF16PtrFromString(userDataFolder)
	if err != nil {
		return err
	}

	hr, _, _ := proc.Call(
		1, // checkRunningInstance = true
		0, // runtimeType = installed (0)
		uintptr(unsafe.Pointer(userDataPtr)),
		0, // options = nil
		completedHandler,
	)
	if hr != 0 {
		return syscall.Errno(hr)
	}
	return nil
}
