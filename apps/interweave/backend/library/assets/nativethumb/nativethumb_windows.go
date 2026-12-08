//go:build windows

package nativethumb

import (
	"context"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	coinitApartmentThreaded = 0x2
	siigbfBiggerSizeOK      = 0x00000001
	siigbfThumbnailOnly     = 0x00000008
	dibRGBColors            = 0
	biRGB                   = 0
	// windowsNativePoolSize 与 assets 侧默认视频/缩略图并发预算（remoteVideoConcurrency=2）保持一致。
	windowsNativePoolSize = 2
)

var (
	modOle32   = windows.NewLazySystemDLL("ole32.dll")
	modShell32 = windows.NewLazySystemDLL("shell32.dll")
	modGdi32   = windows.NewLazySystemDLL("gdi32.dll")
	modUser32  = windows.NewLazySystemDLL("user32.dll")

	procCoInitializeEx          = modOle32.NewProc("CoInitializeEx")
	procCoUninitialize          = modOle32.NewProc("CoUninitialize")
	procSHCreateItemFromParsing = modShell32.NewProc("SHCreateItemFromParsingName")
	procGetObjectW              = modGdi32.NewProc("GetObjectW")
	procGetDIBits               = modGdi32.NewProc("GetDIBits")
	procDeleteObject            = modGdi32.NewProc("DeleteObject")
	procGetDC                   = modUser32.NewProc("GetDC")
	procReleaseDC               = modUser32.NewProc("ReleaseDC")
)

// IID_IShellItemImageFactory = {bcc18b79-ba16-442f-80c4-8a59c30c463b}
var iidIShellItemImageFactory = windows.GUID{
	Data1: 0xbcc18b79,
	Data2: 0xba16,
	Data3: 0x442f,
	Data4: [8]byte{0x80, 0xc4, 0x8a, 0x59, 0xc3, 0x0c, 0x46, 0x3b},
}

type winSize struct {
	cx int32
	cy int32
}

type winBitmap struct {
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

type iShellItemImageFactoryVtbl struct {
	QueryInterface uintptr
	AddRef         uintptr
	Release        uintptr
	GetImage       uintptr
}

type iShellItemImageFactory struct {
	vtbl *iShellItemImageFactoryVtbl
}

func (f *iShellItemImageFactory) Release() {
	if f == nil || f.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(f.vtbl.Release, uintptr(unsafe.Pointer(f)))
}

func (f *iShellItemImageFactory) GetImage(size winSize, flags uint32) (uintptr, error) {
	// x64 Windows ABI: 8-byte SIZE struct is passed in a single register (low 32 = cx, high 32 = cy).
	packedSize := uintptr(uint32(size.cx)) | (uintptr(uint32(size.cy)) << 32)
	var hbitmap uintptr
	hr, _, _ := syscall.SyscallN(
		f.vtbl.GetImage,
		uintptr(unsafe.Pointer(f)),
		packedSize,
		uintptr(flags),
		uintptr(unsafe.Pointer(&hbitmap)),
	)
	if int32(hr) < 0 || hbitmap == 0 {
		return 0, ErrUnsupported
	}
	return hbitmap, nil
}

var (
	winPoolMu sync.Mutex
	winPool   *nativeWorkerPool
)

func getWindowsThumbnailPool() *nativeWorkerPool {
	winPoolMu.Lock()
	defer winPoolMu.Unlock()
	if winPool == nil {
		winPool = newNativeWorkerPool(windowsNativePoolSize, func() func() {
			runtime.LockOSThread()
			hr, _, _ := procCoInitializeEx.Call(0, coinitApartmentThreaded)
			needUninit := int32(hr) >= 0
			return func() {
				if needUninit {
					_, _, _ = procCoUninitialize.Call()
				}
				runtime.UnlockOSThread()
			}
		})
	}
	return winPool
}

func closePlatform(drainTimeout time.Duration) {
	winPoolMu.Lock()
	pool := winPool
	winPool = nil
	winPoolMu.Unlock()
	if pool != nil {
		pool.Close(drainTimeout)
	}
}

func extractPlatform(ctx context.Context, in Input, mode Mode, maxEdge int) ([]byte, error) {
	if in.FilePath == "" {
		// Windows 远程视频/内存图片/PDF 将在 PR-B（Media Foundation + WIC + Windows.Data.Pdf）补齐。
		return nil, ErrPlatformUnsupported
	}
	originalPath := in.FilePath
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	cleaned := filepath.Clean(originalPath)
	// SHCreateItemFromParsingName 不支持 \\?\ 扩展长度前缀（传入会返 E_INVALIDARG），超长路径直接安全降级 404。
	if strings.HasPrefix(cleaned, `\\?\`) || len(cleaned) >= 260 {
		return nil, ErrUnsupported
	}

	pool := getWindowsThumbnailPool()
	return pool.Submit(ctx, func() ([]byte, error) {
		return extractWindowsShellThumbnailSTA(cleaned, maxEdge)
	})
}

func extractWindowsShellThumbnailSTA(path string, maxEdge int) ([]byte, error) {
	pathPtr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, ErrUnsupported
	}

	var factory *iShellItemImageFactory
	hr, _, _ := procSHCreateItemFromParsing.Call(
		uintptr(unsafe.Pointer(pathPtr)),
		0,
		uintptr(unsafe.Pointer(&iidIShellItemImageFactory)),
		uintptr(unsafe.Pointer(&factory)),
	)
	if int32(hr) < 0 || factory == nil {
		return nil, ErrUnsupported
	}
	defer factory.Release()

	size := winSize{cx: int32(maxEdge), cy: int32(maxEdge)}
	hbitmap, err := factory.GetImage(size, siigbfThumbnailOnly|siigbfBiggerSizeOK)
	if err != nil {
		return nil, ErrUnsupported
	}

	bmp, ok := readWinBitmapHeader(hbitmap)
	if !ok || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
		_, _, _ = procDeleteObject.Call(hbitmap)
		return nil, ErrUnsupported
	}
	// 超出单边 4096px 上限时去掉 SIIGBF_BIGGERSIZEOK 重试一次，防止异常 Shell 扩展返回超大 DIB。
	if int(bmp.bmWidth) > maxNativeBitmapEdge || int(bmp.bmHeight) > maxNativeBitmapEdge {
		_, _, _ = procDeleteObject.Call(hbitmap)
		hbitmap, err = factory.GetImage(size, siigbfThumbnailOnly)
		if err != nil {
			return nil, ErrUnsupported
		}
		bmp, ok = readWinBitmapHeader(hbitmap)
		if !ok || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 ||
			int(bmp.bmWidth) > maxNativeBitmapEdge || int(bmp.bmHeight) > maxNativeBitmapEdge {
			_, _, _ = procDeleteObject.Call(hbitmap)
			return nil, ErrUnsupported
		}
	}
	defer func() {
		_, _, _ = procDeleteObject.Call(hbitmap)
	}()

	width := int(bmp.bmWidth)
	height := int(bmp.bmHeight)
	byteLen := int64(width) * int64(height) * 4
	if byteLen <= 0 || byteLen > int64(maxNativeBitmapEdge)*int64(maxNativeBitmapEdge)*4 {
		return nil, ErrUnsupported
	}

	hdc, _, _ := procGetDC.Call(0)
	if hdc == 0 {
		return nil, ErrUnsupported
	}
	defer func() {
		_, _, _ = procReleaseDC.Call(0, hdc)
	}()

	pixels := make([]byte, byteLen)
	bmi := winBitmapInfoHeader{
		biSize:        uint32(unsafe.Sizeof(winBitmapInfoHeader{})),
		biWidth:       int32(width),
		biHeight:      -int32(height), // 负值请求 top-down 32-bit BGRA，避免上下倒置。
		biPlanes:      1,
		biBitCount:    32,
		biCompression: biRGB,
	}

	scanLines, _, _ := procGetDIBits.Call(
		hdc,
		hbitmap,
		0,
		uintptr(height),
		uintptr(unsafe.Pointer(&pixels[0])),
		uintptr(unsafe.Pointer(&bmi)),
		dibRGBColors,
	)
	if scanLines == 0 {
		return nil, ErrUnsupported
	}

	return bgraToThumbnailJPEG(pixels, width, height, maxEdge)
}

func readWinBitmapHeader(hbitmap uintptr) (winBitmap, bool) {
	var bmp winBitmap
	ret, _, _ := procGetObjectW.Call(hbitmap, unsafe.Sizeof(bmp), uintptr(unsafe.Pointer(&bmp)))
	return bmp, ret != 0
}
