//go:build linux

package clipboard

import "context"

func readClipboardText(ctx context.Context) (string, error) {
	return readClipboardTextWithDeps(ctx, defaultLinuxClipboardDeps)
}

func readClipboardTextWithDeps(ctx context.Context, deps linuxClipboardDeps) (string, error) {
	raw, err := readLinuxClipboardMIME(ctx, deps, "", true)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func writeClipboardText(ctx context.Context, text string) error {
	return writeClipboardTextWithDeps(ctx, defaultLinuxClipboardDeps, text)
}

func writeClipboardTextWithDeps(ctx context.Context, deps linuxClipboardDeps, text string) error {
	return writeLinuxClipboardMIME(ctx, deps, "", text, true)
}
