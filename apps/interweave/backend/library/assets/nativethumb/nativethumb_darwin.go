//go:build darwin

package nativethumb

/*
#cgo LDFLAGS: -framework AVFoundation -framework CoreMedia -framework CoreGraphics -framework ImageIO -framework Foundation -framework PDFKit -framework QuickLookThumbnailing
#include <stdlib.h>

void *iw_start_video_thumb(const char *pathOrURL, int isURL, int maxEdge, double quality, int randomFrame, double randRatio);
void  iw_cancel_video_thumb(void *handle);
int   iw_wait_video_thumb(void *handle, unsigned char **outData, size_t *outLen);
void  iw_free_video_thumb(void *handle);
int   iw_extract_image_thumb(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen);
int   iw_extract_image_thumb_data(const unsigned char *data, size_t dataLen, int maxEdge, double quality, unsigned char **outData, size_t *outLen);
int   iw_extract_pdf_thumb_file(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen);
int   iw_extract_pdf_thumb_data(const unsigned char *data, size_t dataLen, int maxEdge, double quality, unsigned char **outData, size_t *outLen);
int   iw_extract_ql_thumb_file(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen);
*/
import "C"

import (
	"context"
	"errors"
	"math/rand/v2"
	"path/filepath"
	"strings"
	"time"
	"unsafe"
)

const (
	darwinThumbOK          = 0
	darwinThumbUnsupported = 1
	darwinThumbCanceled    = 2
)

func extractPlatform(ctx context.Context, in Input, mode Mode, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	quality := float64(DefaultJPEGQuality) / 100.0

	if mode == ModeVideoFrame {
		target := in.FilePath
		isURL := C.int(0)
		if in.LoopbackURL != "" {
			target = in.LoopbackURL
			isURL = 1
		}
		if target == "" {
			return nil, ErrUnsupported
		}
		cTarget := C.CString(target)
		defer C.free(unsafe.Pointer(cTarget))

		randomFlag := C.int(0)
		randRatio := C.double(0)
		if in.RandomFrame {
			randomFlag = 1
			randRatio = C.double(rand.Float64())
		}
		handle := C.iw_start_video_thumb(cTarget, isURL, C.int(maxEdge), C.double(quality), randomFlag, randRatio)
		if handle == nil {
			return nil, ErrUnsupported
		}
		defer C.iw_free_video_thumb(handle)

		stopCancel := context.AfterFunc(ctx, func() {
			C.iw_cancel_video_thumb(handle)
		})
		defer stopCancel()

		var outPtr *C.uchar
		var outLen C.size_t
		status := int(C.iw_wait_video_thumb(handle, &outPtr, &outLen))
		if outPtr != nil {
			defer C.free(unsafe.Pointer(outPtr))
		}
		switch status {
		case darwinThumbOK:
			if outPtr == nil || outLen == 0 {
				return nil, ErrUnsupported
			}
			return C.GoBytes(unsafe.Pointer(outPtr), C.int(outLen)), nil
		case darwinThumbCanceled:
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			return nil, context.Canceled
		case darwinThumbUnsupported:
			return nil, ErrUnsupported
		default:
			return nil, errors.New("nativethumb: macOS video extraction failed")
		}
	}

	if mode == ModePDFPage || (mode == ModeStill && strings.EqualFold(filepath.Ext(in.FilePath), ".pdf")) {
		var outPtr *C.uchar
		var outLen C.size_t
		var status int
		if len(in.Data) > 0 {
			status = int(C.iw_extract_pdf_thumb_data((*C.uchar)(unsafe.Pointer(&in.Data[0])), C.size_t(len(in.Data)), C.int(maxEdge), C.double(quality), &outPtr, &outLen))
		} else if in.FilePath != "" {
			cPath := C.CString(in.FilePath)
			defer C.free(unsafe.Pointer(cPath))
			status = int(C.iw_extract_pdf_thumb_file(cPath, C.int(maxEdge), C.double(quality), &outPtr, &outLen))
		} else {
			return nil, ErrUnsupported
		}
		if outPtr != nil {
			defer C.free(unsafe.Pointer(outPtr))
		}
		if status != darwinThumbOK || outPtr == nil || outLen == 0 {
			return nil, ErrUnsupported
		}
		return C.GoBytes(unsafe.Pointer(outPtr), C.int(outLen)), nil
	}

	// ModeStill: 内存字节（远程非标准图片）或本地文件（ImageIO -> QuickLookThumbnailing 兜底）
	if len(in.Data) > 0 {
		var outPtr *C.uchar
		var outLen C.size_t
		status := int(C.iw_extract_image_thumb_data((*C.uchar)(unsafe.Pointer(&in.Data[0])), C.size_t(len(in.Data)), C.int(maxEdge), C.double(quality), &outPtr, &outLen))
		if outPtr != nil {
			defer C.free(unsafe.Pointer(outPtr))
		}
		if status != darwinThumbOK || outPtr == nil || outLen == 0 {
			return nil, ErrUnsupported
		}
		return C.GoBytes(unsafe.Pointer(outPtr), C.int(outLen)), nil
	}

	if in.FilePath == "" {
		return nil, ErrUnsupported
	}
	cPath := C.CString(in.FilePath)
	defer C.free(unsafe.Pointer(cPath))

	var outPtr *C.uchar
	var outLen C.size_t
	status := int(C.iw_extract_image_thumb(cPath, C.int(maxEdge), C.double(quality), &outPtr, &outLen))
	if outPtr != nil {
		defer C.free(unsafe.Pointer(outPtr))
	}
	if status == darwinThumbOK && outPtr != nil && outLen > 0 {
		return C.GoBytes(unsafe.Pointer(outPtr), C.int(outLen)), nil
	}

	// 本地 Office 等文档兜底走 QuickLookThumbnailing
	var qlPtr *C.uchar
	var qlLen C.size_t
	qlStatus := int(C.iw_extract_ql_thumb_file(cPath, C.int(maxEdge), C.double(quality), &qlPtr, &qlLen))
	if qlPtr != nil {
		defer C.free(unsafe.Pointer(qlPtr))
	}
	if qlStatus != darwinThumbOK || qlPtr == nil || qlLen == 0 {
		return nil, ErrUnsupported
	}
	return C.GoBytes(unsafe.Pointer(qlPtr), C.int(qlLen)), nil
}

func closePlatform(_ time.Duration) {}
