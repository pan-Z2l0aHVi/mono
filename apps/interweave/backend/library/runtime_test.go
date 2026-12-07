package library

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestRuntimeStartAndCloseIdempotent(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime error: %v", err)
	}

	file := filepath.Join(t.TempDir(), "preview.png")
	if err := os.WriteFile(file, []byte("png"), 0o600); err != nil {
		t.Fatalf("write preview fixture: %v", err)
	}
	prepared, err := rt.Core().PrepareFilePreview(file)
	if err != nil {
		t.Fatalf("PrepareFilePreview error: %v", err)
	}
	if prepared.Token == "" || prepared.MediaURL == "" {
		t.Fatalf("expected image preview token and media URL, got %+v", prepared)
	}

	rt.Start(context.Background())
	rt.Start(context.Background()) // 重复 Start 必须幂等

	if err := rt.Close(); err != nil {
		t.Fatalf("first Close error: %v", err)
	}
	if err := rt.Close(); err != nil {
		t.Fatalf("second Close error: %v", err)
	}

	rec := httptest.NewRecorder()
	rt.MediaHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, prepared.MediaURL, nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected pending preview to be cleared on Runtime.Close (404), got %d", rec.Code)
	}

	// Close 之后调用 Start 必须是安全空操作。
	rt.Start(context.Background())
}

func TestRuntimeCloseWithoutStart(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime error: %v", err)
	}
	if err := rt.Close(); err != nil {
		t.Fatalf("Close without Start error: %v", err)
	}
}

// 并发 ServeHTTP 404 与 Runtime.Close() 竞速：
// 验证媒体 404 回写队列关闭保护不会触发 send on closed channel panic，
// 且 -race 下无数据竞争。
func TestRuntimeConcurrentServeHTTP404AndClose(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime error: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	mediaDir := t.TempDir()
	missingFile := filepath.Join(mediaDir, "vanished.mp4")
	if err := os.WriteFile(missingFile, []byte("0123456789"), 0o600); err != nil {
		t.Fatalf("write media fixture: %v", err)
	}
	view, err := rt.Core().CreateResource(context.Background(), core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: missingFile,
	})
	if err != nil {
		t.Fatalf("CreateResource error: %v", err)
	}
	sourceID := view.Sources[0].ID

	// 删除底层文件，使后续 ServeHTTP 命中「库内可用、实际不存在」404 回写路径。
	if err := os.Remove(missingFile); err != nil {
		t.Fatalf("remove media fixture: %v", err)
	}

	rt.Start(context.Background())

	const workers = 16
	const requestsPerWorker = 25
	startGate := make(chan struct{})
	var wg sync.WaitGroup

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-startGate
			for j := 0; j < requestsPerWorker; j++ {
				rec := httptest.NewRecorder()
				req := httptest.NewRequest(http.MethodGet, assets.PathPrefix+sourceID, nil)
				rt.MediaHandler().ServeHTTP(rec, req)
				if rec.Code != http.StatusNotFound {
					t.Errorf("expected 404 for missing file, got %d", rec.Code)
					return
				}
			}
		}()
	}

	// 与 404 洪峰并发触发两次 Close，验证幂等与无 panic。
	var closeWg sync.WaitGroup
	for i := 0; i < 2; i++ {
		closeWg.Add(1)
		go func() {
			defer closeWg.Done()
			<-startGate
			if err := rt.Close(); err != nil {
				t.Errorf("concurrent Close error: %v", err)
			}
		}()
	}

	close(startGate)
	wg.Wait()
	closeWg.Wait()
}

func TestRuntimeCloseShutsDownRecoveryScans(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime error: %v", err)
	}
	if err := rt.Close(); err != nil {
		t.Fatalf("Close error: %v", err)
	}
	if _, err := rt.Core().StartRecoveryScan([]string{"s1"}, t.TempDir()); err == nil {
		t.Fatal("expected StartRecoveryScan to fail after Runtime.Close")
	}
}

func TestRuntimeConcurrentStartAndClose(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime error: %v", err)
	}
	start := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		<-start
		rt.Start(context.Background())
	}()
	go func() {
		defer wg.Done()
		<-start
		if err := rt.Close(); err != nil {
			t.Errorf("Close error: %v", err)
		}
	}()
	close(start)
	wg.Wait()
	if err := rt.Close(); err != nil {
		t.Fatalf("final Close error: %v", err)
	}
}

func TestRuntimeLocalMediaServerLifecycle(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{
		DataDir:                t.TempDir(),
		EnableLocalMediaServer: true,
		IsProduction:           false,
	})
	if err != nil {
		t.Fatalf("NewRuntime with local media server error: %v", err)
	}
	defer func() { _ = rt.Close() }()

	if !strings.HasPrefix(rt.MediaURLBuilder().SourceMediaURL("s1"), "http://127.0.0.1:") {
		t.Fatalf("expected MediaURLBuilder to point to loopback local server, got %q", rt.MediaURLBuilder().SourceMediaURL("s1"))
	}

	file := filepath.Join(t.TempDir(), "clip.mp4")
	if err := os.WriteFile(file, []byte("fake-mp4-bytes"), 0o600); err != nil {
		t.Fatalf("write fixture: %v", err)
	}
	prepared, err := rt.Core().PrepareFilePreview(file)
	if err != nil {
		t.Fatalf("PrepareFilePreview error: %v", err)
	}
	if !strings.HasPrefix(prepared.MediaURL, "http://127.0.0.1:") {
		t.Fatalf("expected loopback URL for pending preview, got %q", prepared.MediaURL)
	}

	resp, err := http.Get(prepared.MediaURL)
	if err != nil {
		t.Fatalf("GET local media preview error: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from local media server, got %d", resp.StatusCode)
	}

	if err := rt.Close(); err != nil {
		t.Fatalf("Close error: %v", err)
	}
	// 关闭后本地端口应拒绝连接。
	if resp2, err := http.Get(prepared.MediaURL); err == nil {
		_ = resp2.Body.Close()
		t.Fatalf("expected local media server to be closed, got status %d", resp2.StatusCode)
	}
}

func TestRuntimeMedia404RouterFailClosedAndRouting(t *testing.T) {
	rt, err := NewRuntime(RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime error: %v", err)
	}
	defer func() { _ = rt.Close() }()

	ctx := context.Background()
	syncRoot := t.TempDir()
	syncedFile := filepath.Join(syncRoot, "item.png")
	if err := os.WriteFile(syncedFile, []byte("png"), 0o600); err != nil {
		t.Fatalf("write synced fixture: %v", err)
	}
	folder, err := rt.Core().AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: syncRoot})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := rt.Core().ReconcileSyncFolder(ctx, folder.ID, core.ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}
	resources, err := rt.Core().ListResources(ctx)
	if err != nil || len(resources) != 1 {
		t.Fatalf("ListResources: %v len=%d", err, len(resources))
	}
	sourceID := resources[0].Sources[0].ID

	// 删除文件但置目录为熔断态：media404Router 必须抑制穿透，不得把库内 Source 标为不可用。
	if err := os.Remove(syncedFile); err != nil {
		t.Fatalf("remove synced file: %v", err)
	}
	if err := rt.Core().SetSyncFolderStatus(ctx, folder.ID, storage.SyncFolderStatusPausedRootMissing, "missing"); err != nil {
		t.Fatalf("SetSyncFolderStatus: %v", err)
	}
	router := media404Router{core: rt.core, gate: rt.gate, syncCoord: nil}
	flipped, err := router.ReportFileUnavailable(ctx, sourceID)
	if err != nil || flipped {
		t.Fatalf("expected (false, nil) under circuit-open, got flipped=%v err=%v", flipped, err)
	}
	afterCircuit, err := rt.Core().ListResources(ctx)
	if err != nil || !afterCircuit[0].Sources[0].Available {
		t.Fatalf("expected source to stay Available=true under circuit-open, got %+v err=%v", afterCircuit, err)
	}

	// 恢复目录为活跃态：分别验证真实 syncCoord 路由与 nil syncCoord 兜底均不穿透到 AvailabilityGate。
	if err := rt.Core().SetSyncFolderStatus(ctx, folder.ID, storage.SyncFolderStatusActive, ""); err != nil {
		t.Fatalf("SetSyncFolderStatus active: %v", err)
	}
	if rt.syncCoordinator == nil {
		t.Fatal("expected non-nil rt.syncCoordinator")
	}
	routerWithSync := media404Router{core: rt.core, gate: rt.gate, syncCoord: rt.syncCoordinator}
	flipped, err = routerWithSync.ReportFileUnavailable(ctx, sourceID)
	if err != nil || flipped {
		t.Fatalf("expected (false, nil) for active sync source with syncCoord, got flipped=%v err=%v", flipped, err)
	}
	flipped, err = router.ReportFileUnavailable(ctx, sourceID)
	if err != nil || flipped {
		t.Fatalf("expected (false, nil) for active sync source even with nil syncCoord, got flipped=%v err=%v", flipped, err)
	}
	afterActive, err := rt.Core().ListResources(ctx)
	if err != nil || !afterActive[0].Sources[0].Available {
		t.Fatalf("expected source to stay Available=true when routed to syncwatch, got %+v err=%v", afterActive, err)
	}

	// 普通非同步文件：回落到 AvailabilityGate 并标为不可用。
	plainFile := filepath.Join(t.TempDir(), "plain.png")
	if err := os.WriteFile(plainFile, []byte("plain"), 0o600); err != nil {
		t.Fatalf("write plain fixture: %v", err)
	}
	plainRes, err := rt.Core().CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: plainFile,
	})
	if err != nil {
		t.Fatalf("CreateResource plain: %v", err)
	}
	if err := os.Remove(plainFile); err != nil {
		t.Fatalf("remove plain file: %v", err)
	}
	flipped, err = router.ReportFileUnavailable(ctx, plainRes.Sources[0].ID)
	if err != nil || !flipped {
		t.Fatalf("expected plain source to flip unavailable via gate, got flipped=%v err=%v", flipped, err)
	}

	// DB 关闭后必须 fail-closed 返回错误，不穿透到 gate。
	_ = rt.Close()
	if flipped, err := router.ReportFileUnavailable(ctx, sourceID); err == nil || flipped {
		t.Fatalf("expected fail-closed error after Close, got flipped=%v err=%v", flipped, err)
	}
}
