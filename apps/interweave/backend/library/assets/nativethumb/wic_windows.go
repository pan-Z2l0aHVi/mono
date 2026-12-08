//go:build windows

// cspell:ignore pbgra clsid wicdecode Fant IWIC pguid clsctx Inproc

package nativethumb

import (
	"context"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	wicDecodeMetadataCacheOnDemand = 0
	wicBitmapDitherTypeNone        = 0
	wicBitmapPaletteTypeCustom     = 0
	wicBitmapInterpolationModeFant = 3
)

var (
	// CLSID_WICImagingFactory = {cacaf262-9370-4615-a13b-9f5539da4c0a}
	clsidWICImagingFactory = windows.GUID{
		Data1: 0xcacaf262,
		Data2: 0x9370,
		Data3: 0x4615,
		Data4: [8]byte{0xa1, 0x3b, 0x9f, 0x55, 0x39, 0xda, 0x4c, 0x0a},
	}

	// IID_IWICImagingFactory = {ec5ec8a9-c395-4314-9c77-54d7a935ff70}
	iidIWICImagingFactory = windows.GUID{
		Data1: 0xec5ec8a9,
		Data2: 0xc395,
		Data3: 0x4314,
		Data4: [8]byte{0x9c, 0x77, 0x54, 0xd7, 0xa9, 0x35, 0xff, 0x70},
	}

	// GUID_WICPixelFormat32bppPBGRA = {6fddc324-4e03-4bfe-b185-3d77768dc910}
	guidWICPixelFormat32bppPBGRA = windows.GUID{
		Data1: 0x6fddc324,
		Data2: 0x4e03,
		Data3: 0x4bfe,
		Data4: [8]byte{0xb1, 0x85, 0x3d, 0x77, 0x76, 0x8d, 0xc9, 0x10},
	}
)

type iWICBitmapSourceVtbl struct {
	iUnknownVtbl
	GetSize        uintptr
	GetPixelFormat uintptr
	GetResolution  uintptr
	CopyPalette    uintptr
	CopyPixels     uintptr
}

type iWICBitmapSource struct {
	vtbl *iWICBitmapSourceVtbl
}

func (s *iWICBitmapSource) Release() {
	if s == nil || s.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(s.vtbl.Release, uintptr(unsafe.Pointer(s)))
}

func (s *iWICBitmapSource) GetSize() (w, h uint32, hr int32) {
	ret, _, _ := syscall.SyscallN(
		s.vtbl.GetSize,
		uintptr(unsafe.Pointer(s)),
		uintptr(unsafe.Pointer(&w)),
		uintptr(unsafe.Pointer(&h)),
	)
	return w, h, int32(ret)
}

func (s *iWICBitmapSource) CopyPixels(stride uint32, buf []byte) int32 {
	if len(buf) == 0 {
		return -1
	}
	hr, _, _ := syscall.SyscallN(
		s.vtbl.CopyPixels,
		uintptr(unsafe.Pointer(s)),
		0, // prc == nil 表示整图
		uintptr(stride),
		uintptr(len(buf)),
		uintptr(unsafe.Pointer(&buf[0])),
	)
	return int32(hr)
}

type iWICFormatConverterVtbl struct {
	iWICBitmapSourceVtbl
	Initialize uintptr
	CanConvert uintptr
}

type iWICFormatConverter struct {
	vtbl *iWICFormatConverterVtbl
}

func (c *iWICFormatConverter) Release() {
	if c == nil || c.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(c.vtbl.Release, uintptr(unsafe.Pointer(c)))
}

func (c *iWICFormatConverter) Initialize(src *iWICBitmapSource, dstFmt *windows.GUID) int32 {
	// Windows x64 ABI: 第 6 参数 alphaThresholdPercent (double) 位于栈上，0x0 对应 0.0。
	hr, _, _ := syscall.SyscallN(
		c.vtbl.Initialize,
		uintptr(unsafe.Pointer(c)),
		uintptr(unsafe.Pointer(src)),
		uintptr(unsafe.Pointer(dstFmt)),
		wicBitmapDitherTypeNone,
		0, // pIPalette
		0, // alphaThresholdPercent = 0.0
		wicBitmapPaletteTypeCustom,
	)
	return int32(hr)
}

type iWICBitmapScalerVtbl struct {
	iWICBitmapSourceVtbl
	Initialize uintptr
}

type iWICBitmapScaler struct {
	vtbl *iWICBitmapScalerVtbl
}

func (s *iWICBitmapScaler) Release() {
	if s == nil || s.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(s.vtbl.Release, uintptr(unsafe.Pointer(s)))
}

func (s *iWICBitmapScaler) Initialize(src *iWICBitmapSource, dstW, dstH uint32) int32 {
	hr, _, _ := syscall.SyscallN(
		s.vtbl.Initialize,
		uintptr(unsafe.Pointer(s)),
		uintptr(unsafe.Pointer(src)),
		uintptr(dstW),
		uintptr(dstH),
		wicBitmapInterpolationModeFant,
	)
	return int32(hr)
}

type iWICBitmapDecoderVtbl struct {
	iUnknownVtbl
	QueryCapability        uintptr
	Initialize             uintptr
	GetContainerFormat     uintptr
	GetDecoderInfo         uintptr
	CopyPalette            uintptr
	GetMetadataQueryReader uintptr
	GetPreview             uintptr
	GetColorContexts       uintptr
	GetThumbnail           uintptr
	GetFrameCount          uintptr
	GetFrame               uintptr
}

type iWICBitmapDecoder struct {
	vtbl *iWICBitmapDecoderVtbl
}

func (d *iWICBitmapDecoder) Release() {
	if d == nil || d.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(d.vtbl.Release, uintptr(unsafe.Pointer(d)))
}

func (d *iWICBitmapDecoder) GetFrame(index uint32) (*iWICBitmapSource, int32) {
	// IWICBitmapFrameDecode 继承自 IWICBitmapSource，直接按基类指针接收。
	var frame *iWICBitmapSource
	hr, _, _ := syscall.SyscallN(
		d.vtbl.GetFrame,
		uintptr(unsafe.Pointer(d)),
		uintptr(index),
		uintptr(unsafe.Pointer(&frame)),
	)
	return frame, int32(hr)
}

type iWICImagingFactoryVtbl struct {
	iUnknownVtbl
	CreateDecoderFromFilename   uintptr
	CreateDecoderFromStream     uintptr
	CreateDecoderFromFileHandle uintptr
	CreateComponentInfo         uintptr
	CreateDecoder               uintptr
	CreateEncoder               uintptr
	CreatePalette               uintptr
	CreateFormatConverter       uintptr
	CreateBitmapScaler          uintptr
}

type iWICImagingFactory struct {
	vtbl *iWICImagingFactoryVtbl
}

func (f *iWICImagingFactory) Release() {
	if f == nil || f.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(f.vtbl.Release, uintptr(unsafe.Pointer(f)))
}

func (f *iWICImagingFactory) CreateDecoderFromFilename(pathUTF16 *uint16) (*iWICBitmapDecoder, int32) {
	var dec *iWICBitmapDecoder
	hr, _, _ := syscall.SyscallN(
		f.vtbl.CreateDecoderFromFilename,
		uintptr(unsafe.Pointer(f)),
		uintptr(unsafe.Pointer(pathUTF16)),
		0, // pguidVendor
		genericRead,
		wicDecodeMetadataCacheOnDemand,
		uintptr(unsafe.Pointer(&dec)),
	)
	return dec, int32(hr)
}

func (f *iWICImagingFactory) CreateDecoderFromStream(stream *iStream) (*iWICBitmapDecoder, int32) {
	var dec *iWICBitmapDecoder
	hr, _, _ := syscall.SyscallN(
		f.vtbl.CreateDecoderFromStream,
		uintptr(unsafe.Pointer(f)),
		uintptr(unsafe.Pointer(stream)),
		0, // pguidVendor
		wicDecodeMetadataCacheOnDemand,
		uintptr(unsafe.Pointer(&dec)),
	)
	return dec, int32(hr)
}

func (f *iWICImagingFactory) CreateFormatConverter() (*iWICFormatConverter, int32) {
	var conv *iWICFormatConverter
	hr, _, _ := syscall.SyscallN(f.vtbl.CreateFormatConverter, uintptr(unsafe.Pointer(f)), uintptr(unsafe.Pointer(&conv)))
	return conv, int32(hr)
}

func (f *iWICImagingFactory) CreateBitmapScaler() (*iWICBitmapScaler, int32) {
	var scaler *iWICBitmapScaler
	hr, _, _ := syscall.SyscallN(f.vtbl.CreateBitmapScaler, uintptr(unsafe.Pointer(f)), uintptr(unsafe.Pointer(&scaler)))
	return scaler, int32(hr)
}

func extractWindowsStillMTA(ctx context.Context, in Input, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := procCoCreateInstance.Find(); err != nil {
		return nil, ErrUnsupported
	}

	var factory *iWICImagingFactory
	hr, _, _ := procCoCreateInstance.Call(
		uintptr(unsafe.Pointer(&clsidWICImagingFactory)),
		0,
		clsctxInprocServer,
		uintptr(unsafe.Pointer(&iidIWICImagingFactory)),
		uintptr(unsafe.Pointer(&factory)),
	)
	if int32(hr) < 0 || factory == nil {
		return nil, ErrUnsupported
	}
	defer factory.Release()

	var decoder *iWICBitmapDecoder
	var hrDec int32
	if in.FilePath != "" {
		pathPtr, err := windows.UTF16PtrFromString(in.FilePath)
		if err != nil {
			return nil, ErrUnsupported
		}
		decoder, hrDec = factory.CreateDecoderFromFilename(pathPtr)
	} else if len(in.Data) > 0 {
		memStream, err := shCreateMemStream(in.Data)
		if err != nil {
			return nil, ErrUnsupported
		}
		defer memStream.Release()
		decoder, hrDec = factory.CreateDecoderFromStream(memStream)
	} else {
		return nil, ErrUnsupported
	}
	if hrDec < 0 || decoder == nil {
		return nil, ErrUnsupported
	}
	defer decoder.Release()

	frame, hrFrame := decoder.GetFrame(0)
	if hrFrame < 0 || frame == nil {
		return nil, ErrUnsupported
	}
	defer frame.Release()

	srcW, srcH, hrSize := frame.GetSize()
	if hrSize < 0 {
		return nil, ErrUnsupported
	}
	dstW, dstH, needScale, ok := fitWICScaleSize(srcW, srcH, maxEdge)
	if !ok {
		return nil, ErrUnsupported
	}

	source := frame
	if needScale {
		scaler, hrScaler := factory.CreateBitmapScaler()
		if hrScaler < 0 || scaler == nil {
			return nil, ErrUnsupported
		}
		defer scaler.Release()
		if scaler.Initialize(frame, dstW, dstH) < 0 {
			return nil, ErrUnsupported
		}
		source = (*iWICBitmapSource)(unsafe.Pointer(scaler))
	}

	converter, hrConv := factory.CreateFormatConverter()
	if hrConv < 0 || converter == nil {
		return nil, ErrUnsupported
	}
	defer converter.Release()
	if converter.Initialize(source, &guidWICPixelFormat32bppPBGRA) < 0 {
		return nil, ErrUnsupported
	}

	outW := int(dstW)
	outH := int(dstH)
	stride := uint32(outW * 4)
	byteLen := int64(outW) * int64(outH) * 4
	if byteLen <= 0 || byteLen > int64(maxNativeBitmapEdge)*int64(maxNativeBitmapEdge)*4 {
		return nil, ErrUnsupported
	}
	pixels := make([]byte, byteLen)
	convSource := (*iWICBitmapSource)(unsafe.Pointer(converter))
	if convSource.CopyPixels(stride, pixels) < 0 {
		return nil, ErrUnsupported
	}

	return bgraToThumbnailJPEG(pixels, outW, outH, maxEdge)
}
