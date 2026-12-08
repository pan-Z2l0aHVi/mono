//go:build linux && (amd64 || arm64)

// cspell:ignore purego dlopen pixbuf rowstride libgobject libglib gerror unref ebitengine gerr libgdk interp

package nativethumb

import (
	"context"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
)

type gdkPixbufBindings struct {
	ready bool

	newFromFileAtScale func(filename string, width, height int32, preserveAspect int32, gerr *uintptr) uintptr
	loaderNew          func() uintptr
	loaderWrite        func(loader uintptr, buf *byte, count uintptr, gerr *uintptr) int32
	loaderClose        func(loader uintptr, gerr *uintptr) int32
	loaderGetPixbuf    func(loader uintptr) uintptr
	getWidth           func(pb uintptr) int32
	getHeight          func(pb uintptr) int32
	getRowstride       func(pb uintptr) int32
	getNChannels       func(pb uintptr) int32
	getPixels          func(pb uintptr) *byte
	scaleSimple        func(src uintptr, destW, destH int32, interpType int32) uintptr

	gObjectUnref func(obj uintptr)
	gErrorFree   func(gerr uintptr)
}

var (
	gdkPixbufOnce sync.Once
	gdkPixbufAPI  gdkPixbufBindings
)

func loadGdkPixbuf() *gdkPixbufBindings {
	gdkPixbufOnce.Do(func() {
		hPB, err := purego.Dlopen("libgdk_pixbuf-2.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		hGObj, err := purego.Dlopen("libgobject-2.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		hGLib, err := purego.Dlopen("libglib-2.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}

		var b gdkPixbufBindings
		purego.RegisterLibFunc(&b.newFromFileAtScale, hPB, "gdk_pixbuf_new_from_file_at_scale")
		purego.RegisterLibFunc(&b.loaderNew, hPB, "gdk_pixbuf_loader_new")
		purego.RegisterLibFunc(&b.loaderWrite, hPB, "gdk_pixbuf_loader_write")
		purego.RegisterLibFunc(&b.loaderClose, hPB, "gdk_pixbuf_loader_close")
		purego.RegisterLibFunc(&b.loaderGetPixbuf, hPB, "gdk_pixbuf_loader_get_pixbuf")
		purego.RegisterLibFunc(&b.getWidth, hPB, "gdk_pixbuf_get_width")
		purego.RegisterLibFunc(&b.getHeight, hPB, "gdk_pixbuf_get_height")
		purego.RegisterLibFunc(&b.getRowstride, hPB, "gdk_pixbuf_get_rowstride")
		purego.RegisterLibFunc(&b.getNChannels, hPB, "gdk_pixbuf_get_n_channels")
		purego.RegisterLibFunc(&b.getPixels, hPB, "gdk_pixbuf_get_pixels")
		purego.RegisterLibFunc(&b.scaleSimple, hPB, "gdk_pixbuf_scale_simple")
		purego.RegisterLibFunc(&b.gObjectUnref, hGObj, "g_object_unref")
		purego.RegisterLibFunc(&b.gErrorFree, hGLib, "g_error_free")

		b.ready = true
		gdkPixbufAPI = b
	})
	if !gdkPixbufAPI.ready {
		return nil
	}
	return &gdkPixbufAPI
}

func extractLinuxStillGdkPixbuf(ctx context.Context, in Input, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	api := loadGdkPixbuf()
	if api == nil {
		return nil, ErrPlatformUnsupported
	}

	if in.FilePath != "" {
		var gerr uintptr
		pb := api.newFromFileAtScale(in.FilePath, int32(maxEdge), int32(maxEdge), 1, &gerr)
		if gerr != 0 {
			api.gErrorFree(gerr)
		}
		if pb == 0 {
			return nil, ErrUnsupported
		}
		defer api.gObjectUnref(pb)
		return encodeGdkPixbuf(api, pb, maxEdge)
	}

	if len(in.Data) > 0 {
		loader := api.loaderNew()
		if loader == 0 {
			return nil, ErrUnsupported
		}
		defer api.gObjectUnref(loader)

		var gerr uintptr
		okWrite := api.loaderWrite(loader, &in.Data[0], uintptr(len(in.Data)), &gerr)
		if gerr != 0 {
			api.gErrorFree(gerr)
			gerr = 0
		}
		okClose := api.loaderClose(loader, &gerr)
		if gerr != 0 {
			api.gErrorFree(gerr)
		}
		if okWrite == 0 || okClose == 0 {
			return nil, ErrUnsupported
		}

		// loaderGetPixbuf 返回借用引用，生命周期由 loader 持有，无需单独 unref。
		pb := api.loaderGetPixbuf(loader)
		if pb == 0 {
			return nil, ErrUnsupported
		}
		return encodeGdkPixbuf(api, pb, maxEdge)
	}

	return nil, ErrUnsupported
}

const gdkInterpBilinear = 2

func encodeGdkPixbuf(api *gdkPixbufBindings, pb uintptr, maxEdge int) ([]byte, error) {
	w := int(api.getWidth(pb))
	h := int(api.getHeight(pb))
	if w <= 0 || h <= 0 || int64(w)*int64(h) > maxGdkPixbufPixels {
		return nil, ErrUnsupported
	}

	// 内存字节解码路径允许原图单边超过 4096px（只要总像素 <= 64 MP），先按等比缩放至 maxEdge 框内再提取像素。
	targetPB := pb
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	if w > maxEdge || h > maxEdge {
		var dstW, dstH int
		if w >= h {
			dstW = maxEdge
			dstH = max(1, (h*maxEdge+w/2)/w)
		} else {
			dstH = maxEdge
			dstW = max(1, (w*maxEdge+h/2)/h)
		}
		scaled := api.scaleSimple(pb, int32(dstW), int32(dstH), gdkInterpBilinear)
		if scaled == 0 {
			return nil, ErrUnsupported
		}
		defer api.gObjectUnref(scaled)
		targetPB = scaled
		w = int(api.getWidth(targetPB))
		h = int(api.getHeight(targetPB))
	}

	rowstride := int(api.getRowstride(targetPB))
	nChannels := int(api.getNChannels(targetPB))
	if w <= 0 || h <= 0 || w > maxNativeBitmapEdge || h > maxNativeBitmapEdge || rowstride <= 0 || (nChannels != 3 && nChannels != 4) {
		return nil, ErrUnsupported
	}
	ptr := api.getPixels(targetPB)
	if ptr == nil {
		return nil, ErrUnsupported
	}
	bufLen := int64(h-1)*int64(rowstride) + int64(w*nChannels)
	if bufLen <= 0 || bufLen > int64(maxNativeBitmapEdge)*int64(maxNativeBitmapEdge)*4 {
		return nil, ErrUnsupported
	}
	pixels := unsafe.Slice(ptr, int(bufLen))
	img, err := gdkPixbufToRGBA(pixels, w, h, rowstride, nChannels)
	if err != nil {
		return nil, ErrUnsupported
	}
	return ResizeAndEncodeJPEG(img, maxEdge, DefaultJPEGQuality)
}
