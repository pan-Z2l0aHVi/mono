package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestComputeWebPreviewBounds(t *testing.T) {
	tests := []struct {
		name                               string
		parentX, parentY, parentW, parentH int
		wantX, wantY, wantW, wantH         int
		wantPositioned                     bool
	}{
		{
			name:           "standard desktop window insets 40px on all four sides",
			parentX:        100,
			parentY:        80,
			parentW:        1200,
			parentH:        800,
			wantX:          140,
			wantY:          120,
			wantW:          1120,
			wantH:          720,
			wantPositioned: true,
		},
		{
			name:           "narrow window clamps to minimum width while staying centered",
			parentX:        50,
			parentY:        60,
			parentW:        400,
			parentH:        700,
			wantX:          70,
			wantY:          100,
			wantW:          360,
			wantH:          620,
			wantPositioned: true,
		},
		{
			name:           "tiny window below minimum does not exceed parent size",
			parentX:        20,
			parentY:        30,
			parentW:        300,
			parentH:        280,
			wantX:          20,
			wantY:          30,
			wantW:          300,
			wantH:          280,
			wantPositioned: true,
		},
		{
			name:           "missing parent falls back to default centered size",
			parentX:        0,
			parentY:        0,
			parentW:        0,
			parentH:        0,
			wantX:          0,
			wantY:          0,
			wantW:          webPreviewDefaultWidth,
			wantH:          webPreviewDefaultHeight,
			wantPositioned: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			x, y, w, h, positioned := computeWebPreviewBounds(tt.parentX, tt.parentY, tt.parentW, tt.parentH)
			if x != tt.wantX || y != tt.wantY || w != tt.wantW || h != tt.wantH || positioned != tt.wantPositioned {
				t.Fatalf("computeWebPreviewBounds(%d,%d,%d,%d) = (%d,%d,%d,%d,%v), want (%d,%d,%d,%d,%v)",
					tt.parentX, tt.parentY, tt.parentW, tt.parentH,
					x, y, w, h, positioned,
					tt.wantX, tt.wantY, tt.wantW, tt.wantH, tt.wantPositioned,
				)
			}
		})
	}
}

func TestBlockWebPreviewAssetServer(t *testing.T) {
	calledNext := false
	handler := blockWebPreviewAssetServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calledNext = true
		w.WriteHeader(http.StatusOK)
	}))

	blockedReq := httptest.NewRequest(http.MethodPost, "/wails/runtime", nil)
	blockedReq.Header.Set("X-Wails-Window-Name", webPreviewWindowName)
	blockedRec := httptest.NewRecorder()
	handler.ServeHTTP(blockedRec, blockedReq)
	if blockedRec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", blockedRec.Code)
	}
	if calledNext {
		t.Fatal("next handler must not be called for web-preview window")
	}

	mainReq := httptest.NewRequest(http.MethodPost, "/wails/runtime", nil)
	mainReq.Header.Set("X-Wails-Window-Name", "main")
	mainRec := httptest.NewRecorder()
	handler.ServeHTTP(mainRec, mainReq)
	if mainRec.Code != http.StatusOK || !calledNext {
		t.Fatalf("main window request should pass through, got status=%d calledNext=%v", mainRec.Code, calledNext)
	}
}
