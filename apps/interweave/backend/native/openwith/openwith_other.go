//go:build !darwin && !windows && !linux

package openwith

import (
	"context"
	"fmt"
	"runtime"
)

func defaultOpenWithName(_ context.Context, _ string, _ bool) (string, error) {
	return "", fmt.Errorf("unsupported operating system: %s", runtime.GOOS)
}

func defaultOpenWithIcon(_ context.Context, _ string, _ bool) (string, error) {
	return "", nil
}

func fileManagerIcon(_ context.Context) (string, error) {
	return "", nil
}
