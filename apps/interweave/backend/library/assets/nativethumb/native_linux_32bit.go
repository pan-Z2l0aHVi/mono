//go:build linux && !amd64 && !arm64

package nativethumb

import "context"

func extractLinuxVideoFrameGStreamer(_ context.Context, _ Input, _ int) ([]byte, error) {
	return nil, ErrPlatformUnsupported
}

func extractLinuxStillGdkPixbuf(_ context.Context, _ Input, _ int) ([]byte, error) {
	return nil, ErrPlatformUnsupported
}
