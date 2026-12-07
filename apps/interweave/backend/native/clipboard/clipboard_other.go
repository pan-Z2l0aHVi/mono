//go:build !darwin && !linux && !windows

package clipboard

import "context"

func readClipboardFilePaths(context.Context) ([]string, error) {
	return nil, unsupportedClipboardError()
}

func writeClipboardFilePath(context.Context, string) error {
	return unsupportedClipboardError()
}
