//go:build windows

// cspell:words shfi shgfi

package openwith

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

const (
	assocFNone              = 0
	assocStrExecutable      = 2
	assocStrFriendlyAppName = 4
	assocStrDefaultIcon     = 15
	hresultPointer          = 0x80004003
	hresultFalse            = 1

	shgfiIcon              = 0x000000100
	shgfiLargeIcon         = 0x000000000
	shgfiUseFileAttributes = 0x000000010
	fileAttributeNormal    = 0x00000080

	winIconDesiredEdge = 64
	dibRGBColors       = 0
	biRGB              = 0
)

var (
	modShlwapi               = syscall.NewLazyDLL("shlwapi.dll")
	modShell32OpenWith       = syscall.NewLazyDLL("shell32.dll")
	modUser32OpenWith        = syscall.NewLazyDLL("user32.dll")
	modGdi32OpenWith         = syscall.NewLazyDLL("gdi32.dll")
	procAssocQueryStringW    = modShlwapi.NewProc("AssocQueryStringW")
	procSHGetFileInfoW       = modShell32OpenWith.NewProc("SHGetFileInfoW")
	procPrivateExtractIconsW = modUser32OpenWith.NewProc("PrivateExtractIconsW")
	procGetIconInfo          = modUser32OpenWith.NewProc("GetIconInfo")
	procDestroyIcon          = modUser32OpenWith.NewProc("DestroyIcon")
	procGetDCOpenWith        = modUser32OpenWith.NewProc("GetDC")
	procReleaseDCOpenWith    = modUser32OpenWith.NewProc("ReleaseDC")
	procGetObjectWOpenWith   = modGdi32OpenWith.NewProc("GetObjectW")
	procGetDIBitsOpenWith    = modGdi32OpenWith.NewProc("GetDIBits")
	procDeleteObjectOpenWith = modGdi32OpenWith.NewProc("DeleteObject")
)

type shFileInfoW struct {
	hIcon         uintptr
	iIcon         int32
	dwAttributes  uint32
	szDisplayName [260]uint16
	szTypeName    [80]uint16
}

type winIconInfo struct {
	fIcon    int32
	xHotspot uint32
	yHotspot uint32
	hbmMask  uintptr
	hbmColor uintptr
}

type winBitmapHeader struct {
	bmType       int32
	bmWidth      int32
	bmHeight     int32
	bmWidthBytes int32
	bmPlanes     uint16
	bmBitsPixel  uint16
	bmBits       uintptr
}

type winBitmapInfoHeader struct {
	biSize          uint32
	biWidth         int32
	biHeight        int32
	biPlanes        uint16
	biBitCount      uint16
	biCompression   uint32
	biSizeImage     uint32
	biXPelsPerMeter int32
	biYPelsPerMeter int32
	biClrUsed       uint32
	biClrImportant  uint32
}

func resolveAssociationKey(target string, isURL bool) (string, error) {
	if isURL {
		parsed, err := url.Parse(target)
		if err != nil {
			return "", fmt.Errorf("parse URL %q: %w", target, err)
		}
		if parsed.Scheme == "" {
			return "", fmt.Errorf("missing URL scheme for %q", target)
		}
		return parsed.Scheme, nil
	}
	extension := filepath.Ext(target)
	if extension == "" {
		return "", fmt.Errorf("file path %q has no extension", target)
	}
	return extension, nil
}

func assocQueryString(assocStr uintptr, association string) (string, error) {
	associationPtr, err := syscall.UTF16PtrFromString(association)
	if err != nil {
		return "", fmt.Errorf("encode association %q: %w", association, err)
	}

	size := uint32(256)
	for {
		buffer := make([]uint16, size)
		hresult, _, _ := procAssocQueryStringW.Call(
			assocFNone,
			assocStr,
			uintptr(unsafe.Pointer(associationPtr)),
			0,
			uintptr(unsafe.Pointer(&buffer[0])),
			uintptr(unsafe.Pointer(&size)),
		)
		switch uint32(hresult) {
		case 0:
			value := strings.TrimSpace(syscall.UTF16ToString(buffer))
			if value == "" {
				return "", fmt.Errorf("no default application found for %q", association)
			}
			return value, nil
		case hresultPointer:
			if size <= uint32(len(buffer)) {
				return "", fmt.Errorf("query default application for %q: buffer size did not grow", association)
			}
		case hresultFalse:
			return "", fmt.Errorf("no default application associated with %q", association)
		default:
			return "", fmt.Errorf("query default application for %q: HRESULT 0x%08x", association, uint32(hresult))
		}
	}
}

func defaultOpenWithName(_ context.Context, target string, isURL bool) (string, error) {
	association, err := resolveAssociationKey(target, isURL)
	if err != nil {
		return "", err
	}
	return assocQueryString(assocStrFriendlyAppName, association)
}

func defaultOpenWithIcon(_ context.Context, target string, isURL bool) (string, error) {
	association, err := resolveAssociationKey(target, isURL)
	if err != nil {
		return "", err
	}

	// 1. 优先从关联的默认应用程序可执行文件提取应用自身图标（与 macOS 保持一致，展示原应用图标而非文档图标）。
	if exePath, exeErr := assocQueryString(assocStrExecutable, association); exeErr == nil {
		cleanedExe := strings.Trim(exePath, `"`)
		if dataURL, iconErr := extractIconFromExecutablePath(cleanedExe, 0); iconErr == nil {
			return dataURL, nil
		}
	}

	// 2. UWP / 特殊关联可能无直接可执行文件，回落到 ASSOCSTR_DEFAULTICON。
	if defIcon, defErr := assocQueryString(assocStrDefaultIcon, association); defErr == nil {
		iconPath, iconIdx := parseWindowsIconLocation(defIcon)
		if iconPath != "" {
			if dataURL, iconErr := extractIconFromExecutablePath(iconPath, iconIdx); iconErr == nil {
				return dataURL, nil
			}
		}
	}

	// 3. 最后兜底：按扩展名查系统 Shell 图标。
	if !isURL {
		return extractShellFileIcon(association, true)
	}
	return "", fmt.Errorf("resolve default application icon for %q", target)
}

func fileManagerIcon(_ context.Context) (string, error) {
	winDir := strings.TrimSpace(os.Getenv("WINDIR"))
	if winDir == "" {
		winDir = `C:\Windows`
	}
	explorerPath := filepath.Join(winDir, "explorer.exe")
	return extractIconFromExecutablePath(explorerPath, 0)
}

func extractIconFromExecutablePath(path string, iconIndex int) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", fmt.Errorf("empty icon source path")
	}
	pathPtr, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return "", err
	}

	// 优先用 PrivateExtractIconsW 提取 64x64 图标，在高分屏菜单中比 32x32 更清晰。
	var hicon uintptr
	var iconID uint32
	extracted, _, _ := procPrivateExtractIconsW.Call(
		uintptr(unsafe.Pointer(pathPtr)),
		uintptr(int32(iconIndex)),
		winIconDesiredEdge,
		winIconDesiredEdge,
		uintptr(unsafe.Pointer(&hicon)),
		uintptr(unsafe.Pointer(&iconID)),
		1,
		0,
	)
	if extracted > 0 && extracted != 0xffffffff && hicon != 0 {
		defer procDestroyIcon.Call(hicon)
		return hiconToPNGDataURL(hicon)
	}

	return extractShellFileIcon(path, false)
}

func extractShellFileIcon(path string, useFileAttributes bool) (string, error) {
	pathPtr, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return "", err
	}
	var shfi shFileInfoW
	flags := uintptr(shgfiIcon | shgfiLargeIcon)
	attrs := uintptr(0)
	if useFileAttributes {
		flags |= shgfiUseFileAttributes
		attrs = fileAttributeNormal
	}
	ret, _, _ := procSHGetFileInfoW.Call(
		uintptr(unsafe.Pointer(pathPtr)),
		attrs,
		uintptr(unsafe.Pointer(&shfi)),
		unsafe.Sizeof(shfi),
		flags,
	)
	if ret == 0 || shfi.hIcon == 0 {
		return "", fmt.Errorf("SHGetFileInfoW failed for %q", path)
	}
	defer procDestroyIcon.Call(shfi.hIcon)
	return hiconToPNGDataURL(shfi.hIcon)
}

func hiconToPNGDataURL(hicon uintptr) (string, error) {
	var info winIconInfo
	ok, _, _ := procGetIconInfo.Call(hicon, uintptr(unsafe.Pointer(&info)))
	if ok == 0 {
		return "", fmt.Errorf("GetIconInfo failed")
	}
	defer func() {
		if info.hbmColor != 0 {
			_, _, _ = procDeleteObjectOpenWith.Call(info.hbmColor)
		}
		if info.hbmMask != 0 {
			_, _, _ = procDeleteObjectOpenWith.Call(info.hbmMask)
		}
	}()

	if info.hbmColor == 0 {
		return "", fmt.Errorf("icon has no color bitmap")
	}

	var bmp winBitmapHeader
	if ret, _, _ := procGetObjectWOpenWith.Call(info.hbmColor, unsafe.Sizeof(bmp), uintptr(unsafe.Pointer(&bmp))); ret == 0 {
		return "", fmt.Errorf("GetObjectW failed for icon bitmap")
	}
	width := int(bmp.bmWidth)
	height := int(bmp.bmHeight)
	if width <= 0 || height <= 0 || width > 512 || height > 512 {
		return "", fmt.Errorf("unexpected icon bitmap dimensions %dx%d", width, height)
	}

	hdc, _, _ := procGetDCOpenWith.Call(0)
	if hdc == 0 {
		return "", fmt.Errorf("GetDC failed")
	}
	defer procReleaseDCOpenWith.Call(0, hdc)

	colorPixels, err := readDIB32TopDown(hdc, info.hbmColor, width, height)
	if err != nil {
		return "", err
	}
	var maskPixels []byte
	if info.hbmMask != 0 {
		maskPixels, _ = readDIB32TopDown(hdc, info.hbmMask, width, height)
	}
	return encodeWinIconPixelsToPNGDataURL(colorPixels, maskPixels, width, height)
}

func readDIB32TopDown(hdc, hbitmap uintptr, width, height int) ([]byte, error) {
	pixels := make([]byte, width*height*4)
	bmi := winBitmapInfoHeader{
		biSize:        uint32(unsafe.Sizeof(winBitmapInfoHeader{})),
		biWidth:       int32(width),
		biHeight:      -int32(height),
		biPlanes:      1,
		biBitCount:    32,
		biCompression: biRGB,
	}
	lines, _, _ := procGetDIBitsOpenWith.Call(
		hdc,
		hbitmap,
		0,
		uintptr(height),
		uintptr(unsafe.Pointer(&pixels[0])),
		uintptr(unsafe.Pointer(&bmi)),
		dibRGBColors,
	)
	if lines == 0 {
		return nil, fmt.Errorf("GetDIBits failed")
	}
	return pixels, nil
}
