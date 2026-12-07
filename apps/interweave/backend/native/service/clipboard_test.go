package service

import (
	"context"
	"path/filepath"
	"testing"
)

// 空串写剪贴板是 no-op：调用方在没有内容可写时就该跳过，这里再清一次是破坏性副作用。
func TestWriteClipboardTextIgnoresEmptyText(t *testing.T) {
	if err := NewOSService().WriteClipboardText(context.Background(), ""); err != nil {
		t.Fatalf("expected empty text to be a no-op, got %v", err)
	}
}

// 取消后的请求不触碰系统剪贴板。
func TestClipboardTextHonoursCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	service := NewOSService()
	if _, err := service.ReadClipboardText(ctx); err == nil {
		t.Fatal("expected a cancelled read to fail")
	}
	if err := service.WriteClipboardText(ctx, "text"); err == nil {
		t.Fatal("expected a cancelled write to fail")
	}
}

func TestWriteClipboardFilePathValidatesInput(t *testing.T) {
	service := NewOSService()

	if err := service.WriteClipboardFilePath(context.Background(), "   "); err == nil {
		t.Fatal("expected blank file path to fail")
	}
	if err := service.WriteClipboardFilePath(context.Background(), filepath.Join(t.TempDir(), "missing.txt")); err == nil {
		t.Fatal("expected missing file path to fail")
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := service.WriteClipboardFilePath(ctx, t.TempDir()); err == nil {
		t.Fatal("expected cancelled context to fail")
	}
}
