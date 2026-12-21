//go:build windows

// cspell:ignore mfplat mfreadwrite mfstartup bgrx scanline DFMT DBGRX Strided uninit

package nativethumb

import (
	"context"
	"image"
	"log"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	// Win7+ 标准 MF_VERSION = (0x0002 << 16) | 0x0070。
	mfVersion = 0x00020070
	// MFSTARTUP_FULL = 0：允许 HTTP scheme handler 访问受控本机 http://127.0.0.1:<port>/t/... 代理。
	mfStartupFull = 0

	mfSourceReaderAllStreams       = uint32(0xFFFFFFFE)
	mfSourceReaderFirstVideoStream = uint32(0xFFFFFFFC)
	mfSourceReaderMediaSource      = uint32(0xFFFFFFFF)

	mfSourceReaderFlagError                   = uint32(0x1)
	mfSourceReaderFlagEndOfStream             = uint32(0x2)
	mfSourceReaderFlagCurrentMediaTypeChanged = uint32(0x20)
)

var (
	modMFPlat      = windows.NewLazySystemDLL("mfplat.dll")
	modMFReadWrite = windows.NewLazySystemDLL("mfreadwrite.dll")

	procMFStartup                   = modMFPlat.NewProc("MFStartup")
	procMFShutdown                  = modMFPlat.NewProc("MFShutdown")
	procMFCreateAttributes          = modMFPlat.NewProc("MFCreateAttributes")
	procMFCreateMediaType           = modMFPlat.NewProc("MFCreateMediaType")
	procMFCreateSourceReaderFromURL = modMFReadWrite.NewProc("MFCreateSourceReaderFromURL")
)

var (
	// MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING = {fb394f3d-ccf1-42ee-bbb3-f9b845d5681d}
	mfSourceReaderEnableVideoProcessing = windows.GUID{
		Data1: 0xfb394f3d,
		Data2: 0xccf1,
		Data3: 0x42ee,
		Data4: [8]byte{0xbb, 0xb3, 0xf9, 0xb8, 0x45, 0xd5, 0x68, 0x1d},
	}

	// MF_MT_MAJOR_TYPE = {48eba18e-f8c9-4687-bf11-0a74c9f96a8f}
	mfMTMajorType = windows.GUID{
		Data1: 0x48eba18e,
		Data2: 0xf8c9,
		Data3: 0x4687,
		Data4: [8]byte{0xbf, 0x11, 0x0a, 0x74, 0xc9, 0xf9, 0x6a, 0x8f},
	}

	// MF_MT_SUBTYPE = {f7e34c9a-42e8-4714-b74b-cb29d72c35e5}
	mfMTSubtype = windows.GUID{
		Data1: 0xf7e34c9a,
		Data2: 0x42e8,
		Data3: 0x4714,
		Data4: [8]byte{0xb7, 0x4b, 0xcb, 0x29, 0xd7, 0x2c, 0x35, 0xe5},
	}

	// MF_MT_FRAME_SIZE = {1652c33d-d6b2-4012-b834-72030849a37d}
	mfMTFrameSize = windows.GUID{
		Data1: 0x1652c33d,
		Data2: 0xd6b2,
		Data3: 0x4012,
		Data4: [8]byte{0xb8, 0x34, 0x72, 0x03, 0x08, 0x49, 0xa3, 0x7d},
	}

	// MF_MT_DEFAULT_STRIDE = {644b4e48-1e02-4516-b0eb-c01ca9d49ac6}
	mfMTDefaultStride = windows.GUID{
		Data1: 0x644b4e48,
		Data2: 0x1e02,
		Data3: 0x4516,
		Data4: [8]byte{0xb0, 0xeb, 0xc0, 0x1c, 0xa9, 0xd4, 0x9a, 0xc6},
	}

	// MF_MT_VIDEO_ROTATION = {c380465d-2271-428c-9b83-ecea3b4a85c1}
	mfMTVideoRotation = windows.GUID{
		Data1: 0xc380465d,
		Data2: 0x2271,
		Data3: 0x428c,
		Data4: [8]byte{0x9b, 0x83, 0xec, 0xea, 0x3b, 0x4a, 0x85, 0xc1},
	}

	// MF_PD_DURATION = {6c990d33-bb8e-477a-8598-0d5d96fcd88a}
	mfPDDuration = windows.GUID{
		Data1: 0x6c990d33,
		Data2: 0xbb8e,
		Data3: 0x477a,
		Data4: [8]byte{0x85, 0x98, 0x0d, 0x5d, 0x96, 0xfc, 0xd8, 0x8a},
	}

	// MFMediaType_Video = {73646976-0000-0010-8000-00aa00389b71}
	mfMediaTypeVideo = windows.GUID{
		Data1: 0x73646976,
		Data2: 0x0000,
		Data3: 0x0010,
		Data4: [8]byte{0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71},
	}

	// MFVideoFormat_RGB32 = D3DFMT_X8R8G8B8 (22 = 0x16)
	mfVideoFormatRGB32 = windows.GUID{
		Data1: 0x00000016,
		Data2: 0x0000,
		Data3: 0x0010,
		Data4: [8]byte{0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71},
	}

	// IID_IMF2DBuffer = {7dc9d5f9-9ed9-44ec-9bbf-0600bb589fbb}
	iidIMF2DBuffer = windows.GUID{
		Data1: 0x7dc9d5f9,
		Data2: 0x9ed9,
		Data3: 0x44ec,
		Data4: [8]byte{0x9b, 0xbf, 0x06, 0x00, 0xbb, 0x58, 0x9f, 0xbb},
	}
)

var (
	mfInitMu       sync.Mutex
	mfStarted      bool
	mfShuttingDown bool
)

func ensureMFStarted() error {
	mfInitMu.Lock()
	defer mfInitMu.Unlock()
	if mfShuttingDown {
		return ErrClosed
	}
	if mfStarted {
		return nil
	}
	if err := procMFStartup.Find(); err != nil {
		return ErrUnsupported
	}
	hr, _, _ := procMFStartup.Call(mfVersion, mfStartupFull)
	if int32(hr) < 0 {
		return ErrUnsupported
	}
	mfStarted = true
	return nil
}

// shutdownMFIfStarted 仅在 MTA 工作池完全排空后由 closePlatform 调用。
// Media Foundation 要求 MFShutdown 在已初始化 COM apartment（与 MFStartup 同为 MTA）的线程执行，
// 因此在独立锁定的 OS 线程上完成 MTA 初始化后再调用 MFShutdown 并配对反初始化，避免污染调用方线程。
func shutdownMFIfStarted(timeout time.Duration) {
	if timeout <= 0 || procMFShutdown.Find() != nil {
		return
	}
	mfInitMu.Lock()
	if !mfStarted || mfShuttingDown {
		mfInitMu.Unlock()
		return
	}
	mfStarted = false
	mfShuttingDown = true
	mfInitMu.Unlock()
	done := make(chan struct{})
	go func() {
		defer func() {
			mfInitMu.Lock()
			mfShuttingDown = false
			mfInitMu.Unlock()
			close(done)
		}()
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		usedRo := false
		needUninit := false
		if procRoInitialize.Find() == nil {
			hr, _, _ := procRoInitialize.Call(roInitMultithreaded)
			if int32(hr) >= 0 {
				usedRo = true
				needUninit = true
			}
		}
		if !needUninit {
			hr, _, _ := procCoInitializeEx.Call(0, coinitMultithreaded)
			if int32(hr) >= 0 {
				needUninit = true
			}
		}
		defer func() {
			if needUninit {
				if usedRo {
					_, _, _ = procRoUninitialize.Call()
				} else {
					_, _, _ = procCoUninitialize.Call()
				}
			}
		}()
		_, _, _ = procMFShutdown.Call()
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-done:
	case <-timer.C:
		log.Printf("interweave: MFShutdown timed out after %s; proceeding with exit", timeout)
	}
}

type iMFAttributesVtbl struct {
	iUnknownVtbl
	GetItem            uintptr
	GetItemType        uintptr
	CompareItem        uintptr
	Compare            uintptr
	GetUINT32          uintptr
	GetUINT64          uintptr
	GetDouble          uintptr
	GetGUID            uintptr
	GetStringLength    uintptr
	GetString          uintptr
	GetAllocatedString uintptr
	GetBlobSize        uintptr
	GetBlob            uintptr
	GetAllocatedBlob   uintptr
	GetUnknown         uintptr
	SetItem            uintptr
	DeleteItem         uintptr
	DeleteAllItems     uintptr
	SetUINT32          uintptr
	SetUINT64          uintptr
	SetDouble          uintptr
	SetGUID            uintptr
	SetString          uintptr
	SetBlob            uintptr
	SetUnknown         uintptr
	LockStore          uintptr
	UnlockStore        uintptr
	GetCount           uintptr
	GetItemByIndex     uintptr
	CopyAllItems       uintptr
}

type iMFAttributes struct {
	vtbl *iMFAttributesVtbl
}

func (a *iMFAttributes) Release() {
	if a == nil || a.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(a.vtbl.Release, uintptr(unsafe.Pointer(a)))
}

func (a *iMFAttributes) GetUINT32(key *windows.GUID) (uint32, bool) {
	var val uint32
	hr, _, _ := syscall.SyscallN(a.vtbl.GetUINT32, uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(&val)))
	return val, int32(hr) >= 0
}

func (a *iMFAttributes) GetUINT64(key *windows.GUID) (uint64, bool) {
	var val uint64
	hr, _, _ := syscall.SyscallN(a.vtbl.GetUINT64, uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(&val)))
	return val, int32(hr) >= 0
}

func (a *iMFAttributes) SetUINT32(key *windows.GUID, val uint32) int32 {
	hr, _, _ := syscall.SyscallN(a.vtbl.SetUINT32, uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(key)), uintptr(val))
	return int32(hr)
}

func (a *iMFAttributes) SetGUID(key *windows.GUID, val *windows.GUID) int32 {
	hr, _, _ := syscall.SyscallN(a.vtbl.SetGUID, uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(val)))
	return int32(hr)
}

type iMFSourceReaderVtbl struct {
	iUnknownVtbl
	GetStreamSelection       uintptr
	SetStreamSelection       uintptr
	GetNativeMediaType       uintptr
	GetCurrentMediaType      uintptr
	SetCurrentMediaType      uintptr
	SetCurrentPosition       uintptr
	ReadSample               uintptr
	Flush                    uintptr
	GetServiceForStream      uintptr
	GetPresentationAttribute uintptr
}

type iMFSourceReader struct {
	vtbl *iMFSourceReaderVtbl
}

func (r *iMFSourceReader) Release() {
	if r == nil || r.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(r.vtbl.Release, uintptr(unsafe.Pointer(r)))
}

func (r *iMFSourceReader) SetStreamSelection(streamIdx uint32, selected bool) int32 {
	var sel uintptr
	if selected {
		sel = 1
	}
	hr, _, _ := syscall.SyscallN(r.vtbl.SetStreamSelection, uintptr(unsafe.Pointer(r)), uintptr(streamIdx), sel)
	return int32(hr)
}

func (r *iMFSourceReader) GetCurrentMediaType(streamIdx uint32) (*iMFAttributes, int32) {
	var mt *iMFAttributes
	hr, _, _ := syscall.SyscallN(r.vtbl.GetCurrentMediaType, uintptr(unsafe.Pointer(r)), uintptr(streamIdx), uintptr(unsafe.Pointer(&mt)))
	return mt, int32(hr)
}

func (r *iMFSourceReader) SetCurrentMediaType(streamIdx uint32, mt *iMFAttributes) int32 {
	hr, _, _ := syscall.SyscallN(r.vtbl.SetCurrentMediaType, uintptr(unsafe.Pointer(r)), uintptr(streamIdx), 0, uintptr(unsafe.Pointer(mt)))
	return int32(hr)
}

func (r *iMFSourceReader) SetCurrentPosition(pos *propVariant) int32 {
	hr, _, _ := syscall.SyscallN(r.vtbl.SetCurrentPosition, uintptr(unsafe.Pointer(r)), uintptr(unsafe.Pointer(&guidNull)), uintptr(unsafe.Pointer(pos)))
	return int32(hr)
}

func (r *iMFSourceReader) ReadSample(streamIdx uint32) (sample *iMFSample, flags uint32, hr int32) {
	var actualIdx uint32
	var ts int64
	ret, _, _ := syscall.SyscallN(
		r.vtbl.ReadSample,
		uintptr(unsafe.Pointer(r)),
		uintptr(streamIdx),
		0,
		uintptr(unsafe.Pointer(&actualIdx)),
		uintptr(unsafe.Pointer(&flags)),
		uintptr(unsafe.Pointer(&ts)),
		uintptr(unsafe.Pointer(&sample)),
	)
	return sample, flags, int32(ret)
}

func (r *iMFSourceReader) GetPresentationAttribute(streamIdx uint32, key *windows.GUID, pv *propVariant) int32 {
	hr, _, _ := syscall.SyscallN(
		r.vtbl.GetPresentationAttribute,
		uintptr(unsafe.Pointer(r)),
		uintptr(streamIdx),
		uintptr(unsafe.Pointer(key)),
		uintptr(unsafe.Pointer(pv)),
	)
	return int32(hr)
}

type iMFSampleVtbl struct {
	iMFAttributesVtbl
	GetSampleFlags            uintptr
	SetSampleFlags            uintptr
	GetSampleTime             uintptr
	SetSampleTime             uintptr
	GetSampleDuration         uintptr
	SetSampleDuration         uintptr
	GetBufferCount            uintptr
	GetBufferByIndex          uintptr
	ConvertToContiguousBuffer uintptr
	AddBuffer                 uintptr
	RemoveBufferByIndex       uintptr
	RemoveAllBuffers          uintptr
	GetTotalLength            uintptr
	CopyToBuffer              uintptr
}

type iMFSample struct {
	vtbl *iMFSampleVtbl
}

func (s *iMFSample) Release() {
	if s == nil || s.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(s.vtbl.Release, uintptr(unsafe.Pointer(s)))
}

func (s *iMFSample) ConvertToContiguousBuffer() (*iMFMediaBuffer, int32) {
	var buf *iMFMediaBuffer
	hr, _, _ := syscall.SyscallN(s.vtbl.ConvertToContiguousBuffer, uintptr(unsafe.Pointer(s)), uintptr(unsafe.Pointer(&buf)))
	return buf, int32(hr)
}

type iMFMediaBufferVtbl struct {
	iUnknownVtbl
	Lock             uintptr
	Unlock           uintptr
	GetCurrentLength uintptr
	SetCurrentLength uintptr
	GetMaxLength     uintptr
}

type iMFMediaBuffer struct {
	vtbl *iMFMediaBufferVtbl
}

func (b *iMFMediaBuffer) Release() {
	if b == nil || b.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(b.vtbl.Release, uintptr(unsafe.Pointer(b)))
}

func (b *iMFMediaBuffer) Lock() (ptr *byte, curLen uint32, hr int32) {
	var maxLen uint32
	ret, _, _ := syscall.SyscallN(
		b.vtbl.Lock,
		uintptr(unsafe.Pointer(b)),
		uintptr(unsafe.Pointer(&ptr)),
		uintptr(unsafe.Pointer(&maxLen)),
		uintptr(unsafe.Pointer(&curLen)),
	)
	return ptr, curLen, int32(ret)
}

func (b *iMFMediaBuffer) Unlock() {
	_, _, _ = syscall.SyscallN(b.vtbl.Unlock, uintptr(unsafe.Pointer(b)))
}

type iMF2DBufferVtbl struct {
	iUnknownVtbl
	Lock2D               uintptr
	Unlock2D             uintptr
	GetScanline0AndPitch uintptr
	IsContiguousFormat   uintptr
	GetContiguousLength  uintptr
	ContiguousCopyTo     uintptr
	ContiguousCopyFrom   uintptr
}

type iMF2DBuffer struct {
	vtbl *iMF2DBufferVtbl
}

func (b *iMF2DBuffer) Release() {
	if b == nil || b.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(b.vtbl.Release, uintptr(unsafe.Pointer(b)))
}

func (b *iMF2DBuffer) Lock2D() (scanline0 *byte, pitch int32, hr int32) {
	ret, _, _ := syscall.SyscallN(
		b.vtbl.Lock2D,
		uintptr(unsafe.Pointer(b)),
		uintptr(unsafe.Pointer(&scanline0)),
		uintptr(unsafe.Pointer(&pitch)),
	)
	return scanline0, pitch, int32(ret)
}

func (b *iMF2DBuffer) Unlock2D() {
	_, _, _ = syscall.SyscallN(b.vtbl.Unlock2D, uintptr(unsafe.Pointer(b)))
}

type mfVideoFormat struct {
	width         int
	height        int
	defaultStride int
	rotation      uint32
}

func readMFVideoFormat(reader *iMFSourceReader) (mfVideoFormat, bool) {
	mt, hr := reader.GetCurrentMediaType(mfSourceReaderFirstVideoStream)
	if hr < 0 || mt == nil {
		return mfVideoFormat{}, false
	}
	defer mt.Release()

	frameSize, ok := mt.GetUINT64(&mfMTFrameSize)
	if !ok {
		return mfVideoFormat{}, false
	}
	w := int(uint32(frameSize >> 32))
	h := int(uint32(frameSize & 0xFFFFFFFF))
	if w <= 0 || h <= 0 || w > maxNativeBitmapEdge || h > maxNativeBitmapEdge {
		return mfVideoFormat{}, false
	}
	stride := w * 4
	if rawStride, ok := mt.GetUINT32(&mfMTDefaultStride); ok && rawStride != 0 {
		stride = int(int32(rawStride))
	}
	rot, _ := mt.GetUINT32(&mfMTVideoRotation)
	return mfVideoFormat{
		width:         w,
		height:        h,
		defaultStride: stride,
		rotation:      rot,
	}, true
}

func extractWindowsVideoFrameMTA(ctx context.Context, source string, maxEdge int, randomFrame bool) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := ensureMFStarted(); err != nil {
		return nil, err
	}
	if err := procMFCreateAttributes.Find(); err != nil {
		return nil, ErrUnsupported
	}
	if err := procMFCreateMediaType.Find(); err != nil {
		return nil, ErrUnsupported
	}
	if err := procMFCreateSourceReaderFromURL.Find(); err != nil {
		return nil, ErrUnsupported
	}

	srcPtr, err := windows.UTF16PtrFromString(source)
	if err != nil {
		return nil, ErrUnsupported
	}

	var attrs *iMFAttributes
	hr, _, _ := procMFCreateAttributes.Call(uintptr(unsafe.Pointer(&attrs)), 1)
	if int32(hr) < 0 || attrs == nil {
		return nil, ErrUnsupported
	}
	defer attrs.Release()
	_ = attrs.SetUINT32(&mfSourceReaderEnableVideoProcessing, 1)

	var reader *iMFSourceReader
	hr, _, _ = procMFCreateSourceReaderFromURL.Call(
		uintptr(unsafe.Pointer(srcPtr)),
		uintptr(unsafe.Pointer(attrs)),
		uintptr(unsafe.Pointer(&reader)),
	)
	if int32(hr) < 0 || reader == nil {
		return nil, ErrUnsupported
	}
	defer reader.Release()

	_ = reader.SetStreamSelection(mfSourceReaderAllStreams, false)
	if reader.SetStreamSelection(mfSourceReaderFirstVideoStream, true) < 0 {
		return nil, ErrUnsupported
	}

	var outType *iMFAttributes
	hr, _, _ = procMFCreateMediaType.Call(uintptr(unsafe.Pointer(&outType)))
	if int32(hr) < 0 || outType == nil {
		return nil, ErrUnsupported
	}
	defer outType.Release()
	if outType.SetGUID(&mfMTMajorType, &mfMediaTypeVideo) < 0 ||
		outType.SetGUID(&mfMTSubtype, &mfVideoFormatRGB32) < 0 ||
		reader.SetCurrentMediaType(mfSourceReaderFirstVideoStream, outType) < 0 {
		return nil, ErrUnsupported
	}

	vf, ok := readMFVideoFormat(reader)
	if !ok {
		return nil, ErrUnsupported
	}

	var durationSec float64
	var durVar propVariant
	if reader.GetPresentationAttribute(mfSourceReaderMediaSource, &mfPDDuration, &durVar) >= 0 {
		if durVar.vt == vtUI8 || durVar.vt == vtI8 {
			durationSec = float64(durVar.val) / 1e7
		}
		durVar.Clear()
	}

	timestamps := SampleTimestampsForMode(durationSec, randomFrame)
	var fallbackImg *image.RGBA

	for idx, sec := range timestamps {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		pos := propVariant{
			vt:  vtI8,
			val: uint64(int64(sec * 1e7)),
		}
		// 若某些容器/流不支持随机 Seek，容忍 SetCurrentPosition 失败并直接读取下一帧。
		_ = reader.SetCurrentPosition(&pos)

		frameImg, updatedVF, ok := readOneMFVideoFrame(ctx, reader, vf)
		vf = updatedVF
		if !ok {
			if idx == 0 {
				// 首次 seek 目标点无帧时回退到 0s 重试一次（短片或关键帧稀疏）。
				zeroPos := propVariant{vt: vtI8, val: 0}
				_ = reader.SetCurrentPosition(&zeroPos)
				frameImg, updatedVF, ok = readOneMFVideoFrame(ctx, reader, vf)
				vf = updatedVF
			}
			if !ok {
				continue
			}
		}

		frameImg = rotateRGBA(frameImg, vf.rotation)
		if !IsBlackImage(frameImg) {
			return ResizeAndEncodeJPEG(frameImg, maxEdge, DefaultJPEGQuality)
		}
		if fallbackImg == nil {
			fallbackImg = frameImg
		}
	}

	if fallbackImg != nil {
		return ResizeAndEncodeJPEG(fallbackImg, maxEdge, DefaultJPEGQuality)
	}
	return nil, ErrUnsupported
}

func readOneMFVideoFrame(ctx context.Context, reader *iMFSourceReader, vf mfVideoFormat) (*image.RGBA, mfVideoFormat, bool) {
	const maxReads = 8
	for i := 0; i < maxReads; i++ {
		if ctx.Err() != nil {
			return nil, vf, false
		}
		sample, flags, hr := reader.ReadSample(mfSourceReaderFirstVideoStream)
		if hr < 0 || (flags&mfSourceReaderFlagError) != 0 {
			if sample != nil {
				sample.Release()
			}
			return nil, vf, false
		}
		if (flags & mfSourceReaderFlagCurrentMediaTypeChanged) != 0 {
			if nextVF, ok := readMFVideoFormat(reader); ok {
				vf = nextVF
			}
		}
		if sample != nil {
			img, ok := sampleToRGBA(sample, vf)
			sample.Release()
			if ok {
				return img, vf, true
			}
		}
		if (flags & mfSourceReaderFlagEndOfStream) != 0 {
			return nil, vf, false
		}
	}
	return nil, vf, false
}

func sampleToRGBA(sample *iMFSample, vf mfVideoFormat) (*image.RGBA, bool) {
	buf, hr := sample.ConvertToContiguousBuffer()
	if hr < 0 || buf == nil {
		return nil, false
	}
	defer buf.Release()

	// 优先使用 IMF2DBuffer::Lock2D 获取真实行 pitch（含负 pitch bottom-up 场景）。
	var buf2D *iMF2DBuffer
	if (*iUnknown)(unsafe.Pointer(buf)).QueryInterface(&iidIMF2DBuffer, unsafe.Pointer(&buf2D)) >= 0 && buf2D != nil {
		defer buf2D.Release()
		scanline0, pitch, hr2 := buf2D.Lock2D()
		if hr2 >= 0 && scanline0 != nil && pitch != 0 {
			defer buf2D.Unlock2D()
			img, err := copyLocked2DBGRX(scanline0, vf.width, vf.height, int(pitch))
			if err == nil {
				return img, true
			}
		}
	}

	ptr, curLen, hr := buf.Lock()
	if hr < 0 || ptr == nil || curLen == 0 {
		return nil, false
	}
	defer buf.Unlock()

	raw := unsafe.Slice(ptr, int(curLen))
	img, err := bgrxStridedToRGBA(raw, vf.width, vf.height, vf.defaultStride)
	if err != nil {
		return nil, false
	}
	return img, true
}

// copyLocked2DBGRX 按 Microsoft Learn IMF2DBuffer::Lock2D 规范将锁定表面拷贝到 top-down RGBA，
// 并将行寻址与像素转换委托给跨平台已测的 bgrxScanlineToRGBA。
//
// IMF2DBuffer::Lock2D 规范：
//   - pbScanline0 始终指向视觉顶行（第 0 行），即使内存为 bottom-up 排列（此时 pbScanline0 位于最高行地址）；
//   - 若 p 指向某行首字节，则 p + pitch 指向下一视觉行首字节（bottom-up 时 pitch < 0，向低地址步进）。
func copyLocked2DBGRX(scanline0 *byte, width, height, pitch int) (*image.RGBA, error) {
	if scanline0 == nil || width <= 0 || height <= 0 || width > maxNativeBitmapEdge || height > maxNativeBitmapEdge {
		return nil, ErrUnsupported
	}
	absPitch := pitch
	if absPitch < 0 {
		absPitch = -absPitch
	}
	rowBytes := width * 4
	if absPitch < rowBytes {
		return nil, ErrUnsupported
	}
	scanline0Offset, span := scanlineWindow(height, absPitch, rowBytes, pitch)
	lowest := unsafe.Add(unsafe.Pointer(scanline0), -scanline0Offset)
	buf := unsafe.Slice((*byte)(lowest), span)
	img, err := bgrxScanlineToRGBA(buf, scanline0Offset, width, height, pitch)
	if err != nil {
		return nil, ErrUnsupported
	}
	return img, nil
}
