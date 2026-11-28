//go:build darwin

package media

/*
#cgo CFLAGS: -fobjc-exceptions
#cgo LDFLAGS: -framework AVFoundation -framework CoreMedia -framework CoreGraphics -framework ImageIO -framework Foundation
#include <stdlib.h>

void *iw_start_video_thumb(const char *path, int maxEdge, double quality);
void  iw_cancel_video_thumb(void *handle);
int   iw_wait_video_thumb(void *handle, unsigned char **outData, size_t *outLen);
void  iw_free_video_thumb(void *handle);
int   iw_extract_image_thumb(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen);
*/
import "C"

import (
	"context"
	"errors"
	"time"
	"unsafe"
)

const (
	darwinThumbOK          = 0
	darwinThumbUnsupported = 1
	darwinThumbCanceled    = 2
)

func extractNativeThumbnailPlatform(ctx context.Context, originalPath string, isVideo bool, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if maxEdge <= 0 {
		maxEdge = thumbnailMaxEdge
	}
	quality := float64(thumbnailJPEGQuality) / 100.0
	cPath := C.CString(originalPath)
	defer C.free(unsafe.Pointer(cPath))

	if !isVideo {
		var outPtr *C.uchar
		var outLen C.size_t
		status := int(C.iw_extract_image_thumb(cPath, C.int(maxEdge), C.double(quality), &outPtr, &outLen))
		if outPtr != nil {
			defer C.free(unsafe.Pointer(outPtr))
		}
		if status != darwinThumbOK || outPtr == nil || outLen == 0 {
			return nil, ErrUnsupportedThumbnail
		}
		return C.GoBytes(unsafe.Pointer(outPtr), C.int(outLen)), nil
	}

	handle := C.iw_start_video_thumb(cPath, C.int(maxEdge), C.double(quality))
	if handle == nil {
		return nil, ErrUnsupportedThumbnail
	}
	defer C.iw_free_video_thumb(handle)

	// 监听 ctx.Done()：先在 Go 侧停止监听再 free handle，确保取消调用永远指向有效引用。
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
			return nil, ErrUnsupportedThumbnail
		}
		return C.GoBytes(unsafe.Pointer(outPtr), C.int(outLen)), nil
	case darwinThumbCanceled:
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		return nil, context.Canceled
	case darwinThumbUnsupported:
		return nil, ErrUnsupportedThumbnail
	default:
		return nil, errors.New("thumbnail: macOS native video extraction failed")
	}
}

func closeNativeThumbnailResourcesPlatform(_ time.Duration) {}
