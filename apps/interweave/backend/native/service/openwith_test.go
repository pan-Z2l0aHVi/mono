package service

import (
	"context"
	"runtime"
	"testing"
)

func TestDefaultOpenWithRejectsBlankTarget(t *testing.T) {
	if _, err := NewOSService().DefaultOpenWith(context.Background(), " "); err == nil {
		t.Fatal("expected blank target to be rejected")
	}
}

func TestDefaultOpenWithIconRejectsBlankTarget(t *testing.T) {
	if _, err := NewOSService().DefaultOpenWithIcon(context.Background(), " "); err == nil {
		t.Fatal("expected blank target to be rejected")
	}
}

func TestLinuxServiceIconsReturnEmptyWithoutError(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("linux-only service icon fallback test")
	}
	svc := NewOSService()
	icon, err := svc.FileManagerIcon(context.Background())
	if err != nil || icon != "" {
		t.Fatalf("FileManagerIcon() = (%q, %v), want (empty, nil)", icon, err)
	}
	appIcon, err := svc.DefaultOpenWithIcon(context.Background(), "/tmp/example.txt")
	if err != nil || appIcon != "" {
		t.Fatalf("DefaultOpenWithIcon() = (%q, %v), want (empty, nil)", appIcon, err)
	}
}
