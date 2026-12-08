//go:build windows

// cspell:ignore winrt bsos argb

package nativethumb

import (
	"bytes"
	"context"
	"image"
	_ "image/png"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	winRTFileAccessModeRead = 0
	// ABI::Windows::UI::Color{A:255, R:255, G:255, B:255}，按 32 位打包传入寄存器。
	winRTColorWhiteOpaque = uint32(0xFFFFFFFF)
)

var (
	// IID_IPdfDocumentStatics = {433a0b5f-c007-4788-90f2-08143d922599}
	iidIPdfDocumentStatics = windows.GUID{
		Data1: 0x433a0b5f,
		Data2: 0xc007,
		Data3: 0x4788,
		Data4: [8]byte{0x90, 0xf2, 0x08, 0x14, 0x3d, 0x92, 0x25, 0x99},
	}

	// IID_IPdfPageRenderOptions = {3c98056f-b7cf-4c29-9a04-52d90267f425}
	iidIPdfPageRenderOptions = windows.GUID{
		Data1: 0x3c98056f,
		Data2: 0xb7cf,
		Data3: 0x4c29,
		Data4: [8]byte{0x9a, 0x04, 0x52, 0xd9, 0x02, 0x67, 0xf4, 0x25},
	}
)

type winRTSize struct {
	Width  float32
	Height float32
}

type iPdfDocumentStaticsVtbl struct {
	iInspectableVtbl
	LoadFromFileAsync               uintptr
	LoadFromFileWithPasswordAsync   uintptr
	LoadFromStreamAsync             uintptr
	LoadFromStreamWithPasswordAsync uintptr
}

type iPdfDocumentStatics struct {
	vtbl *iPdfDocumentStaticsVtbl
}

func (s *iPdfDocumentStatics) Release() {
	if s == nil || s.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(s.vtbl.Release, uintptr(unsafe.Pointer(s)))
}

func (s *iPdfDocumentStatics) LoadFromStreamAsync(ras unsafe.Pointer) (*iAsyncOpPdfDocument, int32) {
	var op *iAsyncOpPdfDocument
	hr, _, _ := syscall.SyscallN(
		s.vtbl.LoadFromStreamAsync,
		uintptr(unsafe.Pointer(s)),
		uintptr(ras),
		uintptr(unsafe.Pointer(&op)),
	)
	return op, int32(hr)
}

type iAsyncOpPdfDocumentVtbl struct {
	iInspectableVtbl
	PutCompleted uintptr
	GetCompleted uintptr
	GetResults   uintptr
}

type iAsyncOpPdfDocument struct {
	vtbl *iAsyncOpPdfDocumentVtbl
}

func (op *iAsyncOpPdfDocument) GetResults() (*iPdfDocument, int32) {
	var doc *iPdfDocument
	hr, _, _ := syscall.SyscallN(
		op.vtbl.GetResults,
		uintptr(unsafe.Pointer(op)),
		uintptr(unsafe.Pointer(&doc)),
	)
	return doc, int32(hr)
}

type iPdfDocumentVtbl struct {
	iInspectableVtbl
	GetPage                uintptr
	GetPageCount           uintptr
	GetIsPasswordProtected uintptr
}

type iPdfDocument struct {
	vtbl *iPdfDocumentVtbl
}

func (d *iPdfDocument) Release() {
	if d == nil || d.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(d.vtbl.Release, uintptr(unsafe.Pointer(d)))
}

func (d *iPdfDocument) PageCount() (uint32, int32) {
	var count uint32
	hr, _, _ := syscall.SyscallN(d.vtbl.GetPageCount, uintptr(unsafe.Pointer(d)), uintptr(unsafe.Pointer(&count)))
	return count, int32(hr)
}

func (d *iPdfDocument) GetPage(index uint32) (*iPdfPage, int32) {
	var page *iPdfPage
	hr, _, _ := syscall.SyscallN(
		d.vtbl.GetPage,
		uintptr(unsafe.Pointer(d)),
		uintptr(index),
		uintptr(unsafe.Pointer(&page)),
	)
	return page, int32(hr)
}

type iPdfPageVtbl struct {
	iInspectableVtbl
	RenderToStreamAsync            uintptr
	RenderWithOptionsToStreamAsync uintptr
	PreparePageAsync               uintptr
	GetIndex                       uintptr
	GetSize                        uintptr
	GetDimensions                  uintptr
	GetRotation                    uintptr
	GetPreferredZoom               uintptr
}

type iPdfPage struct {
	vtbl *iPdfPageVtbl
}

func (p *iPdfPage) Size() (winRTSize, int32) {
	var sz winRTSize
	hr, _, _ := syscall.SyscallN(p.vtbl.GetSize, uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&sz)))
	return sz, int32(hr)
}

func (p *iPdfPage) RenderWithOptionsToStreamAsync(outRAS unsafe.Pointer, opts *iPdfPageRenderOptions) (*iAsyncAction, int32) {
	var act *iAsyncAction
	hr, _, _ := syscall.SyscallN(
		p.vtbl.RenderWithOptionsToStreamAsync,
		uintptr(unsafe.Pointer(p)),
		uintptr(outRAS),
		uintptr(unsafe.Pointer(opts)),
		uintptr(unsafe.Pointer(&act)),
	)
	return act, int32(hr)
}

type iPdfPageRenderOptionsVtbl struct {
	iInspectableVtbl
	GetSourceRect             uintptr
	PutSourceRect             uintptr
	GetDestinationWidth       uintptr
	PutDestinationWidth       uintptr
	GetDestinationHeight      uintptr
	PutDestinationHeight      uintptr
	GetBackgroundColor        uintptr
	PutBackgroundColor        uintptr
	GetIsIgnoringHighContrast uintptr
	PutIsIgnoringHighContrast uintptr
	GetBitmapEncoderId        uintptr
	PutBitmapEncoderId        uintptr
}

type iPdfPageRenderOptions struct {
	vtbl *iPdfPageRenderOptionsVtbl
}

func (o *iPdfPageRenderOptions) Release() {
	if o == nil || o.vtbl == nil {
		return
	}
	_, _, _ = syscall.SyscallN(o.vtbl.Release, uintptr(unsafe.Pointer(o)))
}

func (o *iPdfPageRenderOptions) SetDestinationWidth(w uint32) int32 {
	hr, _, _ := syscall.SyscallN(o.vtbl.PutDestinationWidth, uintptr(unsafe.Pointer(o)), uintptr(w))
	return int32(hr)
}

func (o *iPdfPageRenderOptions) SetDestinationHeight(h uint32) int32 {
	hr, _, _ := syscall.SyscallN(o.vtbl.PutDestinationHeight, uintptr(unsafe.Pointer(o)), uintptr(h))
	return int32(hr)
}

func (o *iPdfPageRenderOptions) SetBackgroundColor(argb uint32) int32 {
	hr, _, _ := syscall.SyscallN(o.vtbl.PutBackgroundColor, uintptr(unsafe.Pointer(o)), uintptr(argb))
	return int32(hr)
}

type iAsyncActionVtbl struct {
	iInspectableVtbl
	PutCompleted uintptr
	GetCompleted uintptr
	GetResults   uintptr
}

type iAsyncAction struct {
	vtbl *iAsyncActionVtbl
}

func (a *iAsyncAction) GetResults() int32 {
	hr, _, _ := syscall.SyscallN(a.vtbl.GetResults, uintptr(unsafe.Pointer(a)))
	return int32(hr)
}

func extractWindowsPDFPageMTA(ctx context.Context, in Input, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := procRoGetActivationFactory.Find(); err != nil {
		return nil, ErrUnsupported
	}
	if err := procRoActivateInstance.Find(); err != nil {
		return nil, ErrUnsupported
	}
	if err := procCreateRandomAccessStreamOverStream.Find(); err != nil {
		return nil, ErrUnsupported
	}

	var inRAS unsafe.Pointer
	if in.FilePath != "" {
		if err := procCreateRandomAccessStreamOnFile.Find(); err != nil {
			return nil, ErrUnsupported
		}
		pathPtr, err := windows.UTF16PtrFromString(in.FilePath)
		if err != nil {
			return nil, ErrUnsupported
		}
		hr, _, _ := procCreateRandomAccessStreamOnFile.Call(
			uintptr(unsafe.Pointer(pathPtr)),
			winRTFileAccessModeRead,
			uintptr(unsafe.Pointer(&iidIRandomAccessStream)),
			uintptr(unsafe.Pointer(&inRAS)),
		)
		if int32(hr) < 0 || inRAS == nil {
			return nil, ErrUnsupported
		}
	} else if len(in.Data) > 0 {
		inMem, err := shCreateMemStream(in.Data)
		if err != nil {
			return nil, ErrUnsupported
		}
		defer inMem.Release()
		hr, _, _ := procCreateRandomAccessStreamOverStream.Call(
			uintptr(unsafe.Pointer(inMem)),
			bsosDefault,
			uintptr(unsafe.Pointer(&iidIRandomAccessStream)),
			uintptr(unsafe.Pointer(&inRAS)),
		)
		if int32(hr) < 0 || inRAS == nil {
			return nil, ErrUnsupported
		}
	} else {
		return nil, ErrUnsupported
	}
	defer closeAndRelease(inRAS)

	docClassHS, err := createHString("Windows.Data.Pdf.PdfDocument")
	if err != nil {
		return nil, ErrUnsupported
	}
	defer deleteHString(docClassHS)

	var statics *iPdfDocumentStatics
	hr, _, _ := procRoGetActivationFactory.Call(
		docClassHS,
		uintptr(unsafe.Pointer(&iidIPdfDocumentStatics)),
		uintptr(unsafe.Pointer(&statics)),
	)
	if int32(hr) < 0 || statics == nil {
		return nil, ErrUnsupported
	}
	defer statics.Release()

	loadOp, hrLoad := statics.LoadFromStreamAsync(inRAS)
	if hrLoad < 0 || loadOp == nil {
		return nil, ErrUnsupported
	}
	defer closeAndRelease(unsafe.Pointer(loadOp))

	if err := waitWinRTAsync(ctx, unsafe.Pointer(loadOp)); err != nil {
		return nil, err
	}
	pdfDoc, hrDoc := loadOp.GetResults()
	if hrDoc < 0 || pdfDoc == nil {
		return nil, ErrUnsupported
	}
	defer pdfDoc.Release()

	pageCount, hrCount := pdfDoc.PageCount()
	if hrCount < 0 || pageCount == 0 {
		return nil, ErrUnsupported
	}

	page, hrPage := pdfDoc.GetPage(0)
	if hrPage < 0 || page == nil {
		return nil, ErrUnsupported
	}
	defer closeAndRelease(unsafe.Pointer(page))

	sz, hrSz := page.Size()
	if hrSz < 0 {
		return nil, ErrUnsupported
	}
	dstW, dstH, ok := fitPDFRenderSize(sz.Width, sz.Height, maxEdge)
	if !ok {
		return nil, ErrUnsupported
	}

	optsClassHS, err := createHString("Windows.Data.Pdf.PdfPageRenderOptions")
	if err != nil {
		return nil, ErrUnsupported
	}
	defer deleteHString(optsClassHS)

	var optsInsp unsafe.Pointer
	hr, _, _ = procRoActivateInstance.Call(optsClassHS, uintptr(unsafe.Pointer(&optsInsp)))
	if int32(hr) < 0 || optsInsp == nil {
		return nil, ErrUnsupported
	}
	var opts *iPdfPageRenderOptions
	hrQI := (*iUnknown)(optsInsp).QueryInterface(&iidIPdfPageRenderOptions, unsafe.Pointer(&opts))
	(*iUnknown)(optsInsp).Release()
	if hrQI < 0 || opts == nil {
		return nil, ErrUnsupported
	}
	defer opts.Release()

	_ = opts.SetDestinationWidth(dstW)
	_ = opts.SetDestinationHeight(dstH)
	_ = opts.SetBackgroundColor(winRTColorWhiteOpaque)

	outMem, err := shCreateMemStream(nil)
	if err != nil {
		return nil, ErrUnsupported
	}
	defer outMem.Release()

	var outRAS unsafe.Pointer
	hr, _, _ = procCreateRandomAccessStreamOverStream.Call(
		uintptr(unsafe.Pointer(outMem)),
		bsosDefault,
		uintptr(unsafe.Pointer(&iidIRandomAccessStream)),
		uintptr(unsafe.Pointer(&outRAS)),
	)
	if int32(hr) < 0 || outRAS == nil {
		return nil, ErrUnsupported
	}
	defer closeAndRelease(outRAS)

	renderAct, hrRender := page.RenderWithOptionsToStreamAsync(outRAS, opts)
	if hrRender < 0 || renderAct == nil {
		return nil, ErrUnsupported
	}
	defer closeAndRelease(unsafe.Pointer(renderAct))

	if err := waitWinRTAsync(ctx, unsafe.Pointer(renderAct)); err != nil {
		return nil, err
	}
	if renderAct.GetResults() < 0 {
		return nil, ErrUnsupported
	}

	renderedBytes, err := readAllIStream(outMem, maxPDFRenderedStreamBytes)
	if err != nil {
		return nil, err
	}
	img, _, err := image.Decode(bytes.NewReader(renderedBytes))
	if err != nil {
		return nil, ErrUnsupported
	}
	return ResizeAndEncodeJPEG(img, maxEdge, DefaultJPEGQuality)
}
