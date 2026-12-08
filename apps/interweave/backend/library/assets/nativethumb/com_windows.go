//go:build windows

// cspell:ignore combase shlwapi shcore coinit uninit clsctx inproc vtui vti8 hstring iids bsos

package nativethumb

import (
	"context"
	"errors"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	coinitApartmentThreaded = 0x2
	coinitMultithreaded     = 0x0
	roInitMultithreaded     = 0x1
	clsctxInprocServer      = 0x1
	genericRead             = 0x80000000

	streamSeekSet = 0
	bsosDefault   = 0

	asyncStatusStarted   = 0
	asyncStatusCompleted = 1
	asyncStatusCanceled  = 2
	asyncStatusError     = 3

	vtI8  = 20
	vtUI8 = 21

	maxPDFRenderedStreamBytes = 32 * 1024 * 1024
)

var (
	modOle32   = windows.NewLazySystemDLL("ole32.dll")
	modCombase = windows.NewLazySystemDLL("combase.dll")
	modShlwapi = windows.NewLazySystemDLL("shlwapi.dll")
	modShcore  = windows.NewLazySystemDLL("shcore.dll")

	procCoInitializeEx    = modOle32.NewProc("CoInitializeEx")
	procCoUninitialize    = modOle32.NewProc("CoUninitialize")
	procCoCreateInstance  = modOle32.NewProc("CoCreateInstance")
	procPropVariantClear  = modOle32.NewProc("PropVariantClear")
	procSHCreateMemStream = modShlwapi.NewProc("SHCreateMemStream")

	procRoInitialize           = modCombase.NewProc("RoInitialize")
	procRoUninitialize         = modCombase.NewProc("RoUninitialize")
	procRoGetActivationFactory = modCombase.NewProc("RoGetActivationFactory")
	procRoActivateInstance     = modCombase.NewProc("RoActivateInstance")
	procWindowsCreateString    = modCombase.NewProc("WindowsCreateString")
	procWindowsDeleteString    = modCombase.NewProc("WindowsDeleteString")

	procCreateRandomAccessStreamOnFile     = modShcore.NewProc("CreateRandomAccessStreamOnFile")
	procCreateRandomAccessStreamOverStream = modShcore.NewProc("CreateRandomAccessStreamOverStream")
)

var (
	guidNull = windows.GUID{}

	// IID_IStream = {0000000c-0000-0000-c000-000000000046}
	iidIStream = windows.GUID{
		Data1: 0x0000000c,
		Data2: 0x0000,
		Data3: 0x0000,
		Data4: [8]byte{0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46},
	}

	// IID_IClosable = {30d5a829-7fa4-4026-83bb-d75bae4ea99e}
	iidIClosable = windows.GUID{
		Data1: 0x30d5a829,
		Data2: 0x7fa4,
		Data3: 0x4026,
		Data4: [8]byte{0x83, 0xbb, 0xd7, 0x5b, 0xae, 0x4e, 0xa9, 0x9e},
	}

	// IID_IAsyncInfo = {00000036-0000-0000-c000-000000000046}
	iidIAsyncInfo = windows.GUID{
		Data1: 0x00000036,
		Data2: 0x0000,
		Data3: 0x0000,
		Data4: [8]byte{0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46},
	}

	// IID_IRandomAccessStream = {905a0fe1-bc53-11df-8c49-001e4fc686da}
	iidIRandomAccessStream = windows.GUID{
		Data1: 0x905a0fe1,
		Data2: 0xbc53,
		Data3: 0x11df,
		Data4: [8]byte{0x8c, 0x49, 0x00, 0x1e, 0x4f, 0xc6, 0x86, 0xda},
	}
)

type iUnknownVtbl struct {
	QueryInterface uintptr
	AddRef         uintptr
	Release        uintptr
}

type iUnknown struct {
	vtbl *iUnknownVtbl
}

func (u *iUnknown) QueryInterface(iid *windows.GUID, out unsafe.Pointer) int32 {
	if u == nil || u.vtbl == nil {
		return -1
	}
	hr, _, _ := syscall.SyscallN(u.vtbl.QueryInterface, uintptr(unsafe.Pointer(u)), uintptr(unsafe.Pointer(iid)), uintptr(out))
	return int32(hr)
}

func (u *iUnknown) Release() {
	if u == nil || u.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(u.vtbl.Release, uintptr(unsafe.Pointer(u)))
}

type iInspectableVtbl struct {
	iUnknownVtbl
	GetIids             uintptr
	GetRuntimeClassName uintptr
	GetTrustLevel       uintptr
}

type iClosableVtbl struct {
	iInspectableVtbl
	Close uintptr
}

type iClosable struct {
	vtbl *iClosableVtbl
}

func (c *iClosable) Close() {
	if c == nil || c.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(c.vtbl.Close, uintptr(unsafe.Pointer(c)))
}

func (c *iClosable) Release() {
	if c == nil || c.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(c.vtbl.Release, uintptr(unsafe.Pointer(c)))
}

// closeAndRelease 先尝试以 IClosable::Close 立即释放底层文件/流句柄，再调用 IUnknown::Release。
func closeAndRelease(ptr unsafe.Pointer) {
	if ptr == nil {
		return
	}
	unk := (*iUnknown)(ptr)
	var closable *iClosable
	if unk.QueryInterface(&iidIClosable, unsafe.Pointer(&closable)) >= 0 && closable != nil {
		closable.Close()
		closable.Release()
	}
	unk.Release()
}

type iAsyncInfoVtbl struct {
	iInspectableVtbl
	GetId        uintptr
	GetStatus    uintptr
	GetErrorCode uintptr
	Cancel       uintptr
	Close        uintptr
}

type iAsyncInfo struct {
	vtbl *iAsyncInfoVtbl
}

func (a *iAsyncInfo) Status() (uint32, int32) {
	var st uint32
	hr, _, _ := syscall.SyscallN(a.vtbl.GetStatus, uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(&st)))
	return st, int32(hr)
}

func (a *iAsyncInfo) Cancel() {
	if a == nil || a.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(a.vtbl.Cancel, uintptr(unsafe.Pointer(a)))
}

func (a *iAsyncInfo) Close() {
	if a == nil || a.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(a.vtbl.Close, uintptr(unsafe.Pointer(a)))
}

func (a *iAsyncInfo) Release() {
	if a == nil || a.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(a.vtbl.Release, uintptr(unsafe.Pointer(a)))
}

// waitWinRTAsync 使用短退避轮询等待 WinRT IAsyncInfo 完成，严格响应 ctx 取消并调用 Cancel/Close。
func waitWinRTAsync(ctx context.Context, asyncObj unsafe.Pointer) error {
	if asyncObj == nil {
		return ErrUnsupported
	}
	var info *iAsyncInfo
	if (*iUnknown)(asyncObj).QueryInterface(&iidIAsyncInfo, unsafe.Pointer(&info)) < 0 || info == nil {
		return ErrUnsupported
	}
	defer info.Release()

	delay := time.Millisecond
	const maxDelay = 10 * time.Millisecond
	for {
		st, hr := info.Status()
		if hr < 0 {
			return ErrUnsupported
		}
		switch st {
		case asyncStatusCompleted:
			return nil
		case asyncStatusCanceled:
			return context.Canceled
		case asyncStatusError:
			return ErrUnsupported
		case asyncStatusStarted:
			if err := ctx.Err(); err != nil {
				info.Cancel()
				return err
			}
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				info.Cancel()
				return ctx.Err()
			case <-timer.C:
			}
			if delay < maxDelay {
				delay *= 2
				if delay > maxDelay {
					delay = maxDelay
				}
			}
		default:
			return ErrUnsupported
		}
	}
}

type iStreamVtbl struct {
	iUnknownVtbl
	Read         uintptr
	Write        uintptr
	Seek         uintptr
	SetSize      uintptr
	CopyTo       uintptr
	Commit       uintptr
	Revert       uintptr
	LockRegion   uintptr
	UnlockRegion uintptr
	Stat         uintptr
	Clone        uintptr
}

type iStream struct {
	vtbl *iStreamVtbl
}

func (s *iStream) Release() {
	if s == nil || s.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(s.vtbl.Release, uintptr(unsafe.Pointer(s)))
}

func (s *iStream) SeekStart() int32 {
	var newPos uint64
	hr, _, _ := syscall.SyscallN(
		s.vtbl.Seek,
		uintptr(unsafe.Pointer(s)),
		0,
		streamSeekSet,
		uintptr(unsafe.Pointer(&newPos)),
	)
	return int32(hr)
}

func (s *iStream) Read(buf []byte) (uint32, int32) {
	if len(buf) == 0 {
		return 0, 0
	}
	var read uint32
	hr, _, _ := syscall.SyscallN(
		s.vtbl.Read,
		uintptr(unsafe.Pointer(s)),
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
		uintptr(unsafe.Pointer(&read)),
	)
	return read, int32(hr)
}

func shCreateMemStream(data []byte) (*iStream, error) {
	if err := procSHCreateMemStream.Find(); err != nil {
		return nil, ErrUnsupported
	}
	var ptr uintptr
	var length uintptr
	if len(data) > 0 {
		ptr = uintptr(unsafe.Pointer(&data[0]))
		length = uintptr(len(data))
	}
	ret, _, _ := procSHCreateMemStream.Call(ptr, length)
	if ret == 0 {
		return nil, ErrUnsupported
	}
	// SHCreateMemStream 返回原生 COM 堆对象指针，非 Go 堆指针。
	var stream *iStream
	*(*uintptr)(unsafe.Pointer(&stream)) = ret
	return stream, nil
}

func readAllIStream(stream *iStream, maxBytes int) ([]byte, error) {
	if stream == nil {
		return nil, ErrUnsupported
	}
	if hr := stream.SeekStart(); hr < 0 {
		return nil, ErrUnsupported
	}
	var out []byte
	chunk := make([]byte, 32*1024)
	for {
		n, hr := stream.Read(chunk)
		if hr < 0 {
			return nil, ErrUnsupported
		}
		if n == 0 {
			break
		}
		if len(out)+int(n) > maxBytes {
			return nil, errors.New("nativethumb: rendered stream exceeds limit")
		}
		out = append(out, chunk[:n]...)
		if int(n) < len(chunk) {
			// 继续读一次确认 EOF，部分 IStream 实现会返回短读。
			continue
		}
	}
	if len(out) == 0 {
		return nil, ErrUnsupported
	}
	return out, nil
}

// propVariant 对应 64 位 Windows PROPVARIANT（24 字节），仅用于 VT_I8 / VT_UI8 时间戳与时长字段。
type propVariant struct {
	vt  uint16
	r1  uint16
	r2  uint16
	r3  uint16
	val uint64
	pad uint64
}

func (p *propVariant) Clear() {
	if procPropVariantClear.Find() == nil {
		_, _, _ = procPropVariantClear.Call(uintptr(unsafe.Pointer(p)))
	}
}

func createHString(s string) (uintptr, error) {
	if err := procWindowsCreateString.Find(); err != nil {
		return 0, ErrUnsupported
	}
	u16, err := windows.UTF16FromString(s)
	if err != nil || len(u16) == 0 {
		return 0, ErrUnsupported
	}
	// UTF16FromString 末尾包含 NUL 终止符，length 不含 NUL。
	var hs uintptr
	hr, _, _ := procWindowsCreateString.Call(
		uintptr(unsafe.Pointer(&u16[0])),
		uintptr(len(u16)-1),
		uintptr(unsafe.Pointer(&hs)),
	)
	if int32(hr) < 0 || hs == 0 {
		return 0, ErrUnsupported
	}
	return hs, nil
}

func deleteHString(hs uintptr) {
	if hs != 0 && procWindowsDeleteString.Find() == nil {
		_, _, _ = procWindowsDeleteString.Call(hs)
	}
}
