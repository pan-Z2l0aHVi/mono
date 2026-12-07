package service

import (
	"context"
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
