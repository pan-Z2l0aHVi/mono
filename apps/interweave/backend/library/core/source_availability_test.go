package core

import (
	"context"
	"errors"
	"io/fs"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func openAvailabilityDB(t *testing.T) *storage.DB {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "availability.db"))
	if err != nil {
		t.Fatalf("open test database: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func seedResource(t *testing.T, db *storage.DB, id string) {
	t.Helper()
	now := time.Now().UnixMilli()
	if err := (storage.ResourceStore{}).Insert(context.Background(), db.SqlDB(), storage.ResourceModel{
		ID: id, Title: id, CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatalf("insert resource %s: %v", id, err)
	}
}

// seedSource 直接落库一条 Source，使用例能自由设定 available、首选角色与既有元数据。
func seedSource(t *testing.T, db *storage.DB, id string, srcType storage.SourceType, location string, available bool, preferred bool, metadataJSON string) {
	t.Helper()
	seedResource(t, db, "resource-"+id)
	now := time.Now().UnixMilli()
	if err := (storage.SourceStore{}).Insert(context.Background(), db.SqlDB(), storage.SourceModel{
		ID: id, ResourceID: "resource-" + id, Type: srcType, Location: location,
		Available: available, IsPreferred: preferred, MetadataJSON: metadataJSON,
		CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatalf("insert source %s: %v", id, err)
	}
}

func readSource(t *testing.T, db *storage.DB, id string) storage.SourceModel {
	t.Helper()
	src, err := (storage.SourceStore{}).Get(context.Background(), db.SqlDB(), id)
	if err != nil {
		t.Fatalf("read source %s: %v", id, err)
	}
	return src
}

func writeFixture(t *testing.T, path string) {
	t.Helper()
	if err := os.WriteFile(path, []byte("0123456789"), 0o600); err != nil {
		t.Fatalf("write fixture %s: %v", path, err)
	}
}

func TestApplyFileAvailabilityReportsRealFlip(t *testing.T) {
	db := openAvailabilityDB(t)
	seedSource(t, db, "source-flip", storage.SourceTypeFile, filepath.Join(t.TempDir(), "gone.mp4"), true, true, "")
	svc := NewLibrary(db, remote.NewFetcher())

	change, err := svc.ApplyFileAvailability(context.Background(), "source-flip", false)
	if err != nil {
		t.Fatalf("ApplyFileAvailability error: %v", err)
	}
	if change == nil {
		t.Fatal("expected a change for a real flip, got nil")
	}
	if change.SourceID != "source-flip" || change.ResourceID != "resource-source-flip" {
		t.Fatalf("unexpected change identity: %+v", change)
	}
	if change.Type != storage.SourceTypeFile || change.Available || change.ChangedAt == 0 {
		t.Fatalf("unexpected change payload: %+v", change)
	}
	if stored := readSource(t, db, "source-flip"); stored.Available {
		t.Fatal("expected availability persisted as false")
	}
}

// 同值必须是完全 no-op：不写 updated_at，否则每次文件写入事件都会搅乱列表排序。
func TestApplyFileAvailabilitySameValueKeepsUpdatedAt(t *testing.T) {
	db := openAvailabilityDB(t)
	present := filepath.Join(t.TempDir(), "here.mp4")
	writeFixture(t, present)
	seedSource(t, db, "source-stable", storage.SourceTypeFile, present, true, true, "")
	svc := NewLibrary(db, remote.NewFetcher())
	// Record 会把哈希放到后台协程；测试结束前停止，避免它在 TempDir 清理后继续读文件。
	t.Cleanup(svc.ingest.fingerprints.Stop)
	if _, err := db.SqlDB().ExecContext(context.Background(), "UPDATE sources SET updated_at = 1 WHERE id = ?", "source-stable"); err != nil {
		t.Fatalf("seed source timestamp: %v", err)
	}
	before := readSource(t, db, "source-stable")
	change, err := svc.ApplyFileAvailability(context.Background(), "source-stable", true)
	if err != nil {
		t.Fatalf("ApplyFileAvailability error: %v", err)
	}
	if change != nil {
		t.Fatalf("expected no change for identical availability, got %+v", change)
	}
	if after := readSource(t, db, "source-stable"); after.UpdatedAt != before.UpdatedAt {
		t.Fatalf("expected updated_at untouched (%d), got %d", before.UpdatedAt, after.UpdatedAt)
	}
}

// Source 已删不是错误：移除 Resource 会级联删掉它的 Source。
func TestApplyFileAvailabilityOnMissingSourceIsNotError(t *testing.T) {
	db := openAvailabilityDB(t)
	svc := NewLibrary(db, remote.NewFetcher())

	change, err := svc.ApplyFileAvailability(context.Background(), "source-absent", false)
	if err != nil {
		t.Fatalf("expected no error for missing source, got %v", err)
	}
	if change != nil {
		t.Fatalf("expected no change for missing source, got %+v", change)
	}
}

func TestApplyFileAvailabilityRejectsNonFileSource(t *testing.T) {
	db := openAvailabilityDB(t)
	seedSource(t, db, "source-url", storage.SourceTypeURL, "https://example.com", true, true, "")
	svc := NewLibrary(db, remote.NewFetcher())

	if _, err := svc.ApplyFileAvailability(context.Background(), "source-url", false); !errors.Is(err, ErrOnlyFileSourceRefreshable) {
		t.Fatalf("expected ErrOnlyFileSourceRefreshable, got %v", err)
	}
}

// size 只在翻转的是首选文件 Source 时才有值：size 由首选 Source 派生。
func TestApplyFileAvailabilityCarriesSizeOnlyForPreferred(t *testing.T) {
	db := openAvailabilityDB(t)
	directory := resolveFixtureRoot(t, t.TempDir())
	primary := filepath.Join(directory, "primary.mp4")
	backup := filepath.Join(directory, "backup.mp4")
	writeFixture(t, primary)
	writeFixture(t, backup)
	seedSource(t, db, "source-primary", storage.SourceTypeFile, primary, true, true, "")
	seedSource(t, db, "source-backup", storage.SourceTypeFile, backup, true, false, "")
	svc := NewLibrary(db, remote.NewFetcher())

	// 先把首选翻成不可用再翻回可用，使翻转真实发生且 size 应当有值。
	disabled, err := svc.ApplyFileAvailability(context.Background(), "source-primary", false)
	if err != nil || disabled == nil {
		t.Fatalf("expected preferred disable to be reported, change=%+v err=%v", disabled, err)
	}
	restored, err := svc.ApplyFileAvailability(context.Background(), "source-primary", true)
	if err != nil || restored == nil {
		t.Fatalf("expected preferred restore to be reported, change=%+v err=%v", restored, err)
	}
	if restored.SizeBytes == nil || *restored.SizeBytes != 10 {
		t.Fatalf("expected size 10 for preferred flip, got %+v", restored.SizeBytes)
	}

	disableBackup, err := svc.ApplyFileAvailability(context.Background(), "source-backup", false)
	if err != nil || disableBackup == nil {
		t.Fatalf("expected backup disable to be reported, change=%+v err=%v", disableBackup, err)
	}
	restoreBackup, err := svc.ApplyFileAvailability(context.Background(), "source-backup", true)
	if err != nil || restoreBackup == nil {
		t.Fatalf("expected backup restore to be reported, change=%+v err=%v", restoreBackup, err)
	}
	if restoreBackup.SizeBytes != nil {
		t.Fatalf("expected no size for non-preferred flip, got %d", *restoreBackup.SizeBytes)
	}
}

// 三态的核心：无法判定不落库，保留原值与 updated_at。
func TestProbeURLSourceOnOpenKeepsValueWhenInconclusive(t *testing.T) {
	origBudget := probeBudgetOnOpen
	probeBudgetOnOpen = 100 * time.Millisecond
	t.Cleanup(func() { probeBudgetOnOpen = origBudget })

	db := openAvailabilityDB(t)
	hanging := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		// 挂起上限由本用例装进去的预算推导，不写死 30s：这个数的职责只是「远长于任何预算」。
		case <-time.After(20 * probeBudgetOnOpen):
		}
	}))
	defer hanging.Close()
	location, err := normalize.URL(hanging.URL)
	if err != nil {
		t.Fatalf("normalize.URL error: %v", err)
	}
	seedSource(t, db, "source-hanging", storage.SourceTypeURL, location, false, true, "")
	before := readSource(t, db, "source-hanging")
	svc := NewLibrary(db, remote.NewFetcher())

	res, err := svc.ProbeURLSourceOnOpen(context.Background(), "source-hanging")
	if err != nil {
		t.Fatalf("ProbeURLSourceOnOpen error: %v", err)
	}
	if res.Outcome != ProbeOutcomeInconclusive {
		t.Fatalf("expected ProbeOutcomeInconclusive, got %q", res.Outcome)
	}
	if res.Resource != nil {
		t.Fatalf("expected nil Resource on Inconclusive, got %+v", res.Resource)
	}
	if res.Source.ID != "source-hanging" || res.Source.Available != before.Available {
		t.Fatalf("expected Inconclusive to preserve Source snapshot, got %+v (before available=%v)", res.Source, before.Available)
	}
	after := readSource(t, db, "source-hanging")
	if after.Available != before.Available {
		t.Fatalf("expected availability untouched, %v -> %v", before.Available, after.Available)
	}
	if after.UpdatedAt != before.UpdatedAt {
		t.Fatalf("expected updated_at untouched (%d), got %d", before.UpdatedAt, after.UpdatedAt)
	}
}

// 服务端明确拒绝要落库为失效，并把结论带回调用方。
func TestProbeURLSourceOnOpenPersistsRejection(t *testing.T) {
	db := openAvailabilityDB(t)
	dead := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))
	defer dead.Close()
	location, err := normalize.URL(dead.URL)
	if err != nil {
		t.Fatalf("normalize.URL error: %v", err)
	}
	seedSource(t, db, "source-dead", storage.SourceTypeURL, location, true, true, "")
	svc := NewLibrary(db, remote.NewFetcher())

	res, err := svc.ProbeURLSourceOnOpen(context.Background(), "source-dead")
	if err != nil {
		t.Fatalf("ProbeURLSourceOnOpen error: %v", err)
	}
	if res.Outcome != ProbeOutcomeUnavailable {
		t.Fatalf("expected ProbeOutcomeUnavailable, got %q", res.Outcome)
	}
	if res.Source.Available || res.Resource == nil {
		t.Fatalf("expected unavailable source and assembled resource, got %+v", res)
	}
	if stored := readSource(t, db, "source-dead"); stored.Available {
		t.Fatal("expected availability persisted as false")
	}
}

// 打开抽屉不该顺手抹掉已知标题：探测未取回元数据时保留既有 metadata_json。
func TestProbeURLSourceOnOpenKeepsMetadataWhenFetchFails(t *testing.T) {
	db := openAvailabilityDB(t)
	broken := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer broken.Close()
	location, err := normalize.URL(broken.URL)
	if err != nil {
		t.Fatalf("normalize.URL error: %v", err)
	}
	metadata := `{"title":"Known Title"}`
	seedSource(t, db, "source-broken", storage.SourceTypeURL, location, true, true, metadata)
	svc := NewLibrary(db, remote.NewFetcher())

	if _, err := svc.ProbeURLSourceOnOpen(context.Background(), "source-broken"); err != nil {
		t.Fatalf("ProbeURLSourceOnOpen error: %v", err)
	}
	if stored := readSource(t, db, "source-broken"); stored.MetadataJSON != metadata {
		t.Fatalf("expected metadata preserved, got %q", stored.MetadataJSON)
	}
}

func TestProbeURLSourceOnOpenRejectsFileSource(t *testing.T) {
	db := openAvailabilityDB(t)
	present := filepath.Join(t.TempDir(), "here.mp4")
	writeFixture(t, present)
	seedSource(t, db, "source-file", storage.SourceTypeFile, present, true, true, "")
	svc := NewLibrary(db, remote.NewFetcher())

	if _, err := svc.ProbeURLSourceOnOpen(context.Background(), "source-file"); !errors.Is(err, ErrOnlyURLSourceRefreshable) {
		t.Fatalf("expected ErrOnlyURLSourceRefreshable, got %v", err)
	}
}

// 入口集合变化后必须请求监听重建，否则新纳入的文件要等下一次定期对账才被监听。
func TestSourceMutationsResyncIndex(t *testing.T) {
	db := openAvailabilityDB(t)
	fetcher := remote.NewFetcher()
	lib := NewLibrary(db, fetcher)
	sourceSvc, resourceSvc := lib, lib
	sync := &recordingIndexSync{}
	sourceSvc.SetIndexSync(sync)
	resourceSvc.SetIndexSync(sync)
	ctx := context.Background()
	directory := resolveFixtureRoot(t, t.TempDir())
	primary := filepath.Join(directory, "primary.mp4")
	spare := filepath.Join(directory, "spare.mp4")
	writeFixture(t, primary)
	writeFixture(t, spare)
	seedResource(t, db, "resource-anchor")

	findSourceID := func(v *ResourceView, location string) string {
		for _, s := range v.Sources {
			if s.Location == location {
				return s.ID
			}
		}
		t.Fatalf("source with location %q not found in %+v", location, v.Sources)
		return ""
	}
	afterFile, err := sourceSvc.AddSource(ctx, "resource-anchor", storage.SourceTypeFile, primary)
	if err != nil {
		t.Fatalf("AddSource error: %v", err)
	}
	fileSrcID := findSourceID(afterFile, primary)
	afterURL, err := sourceSvc.AddSource(ctx, "resource-anchor", storage.SourceTypeURL, "https://example.com/a")
	if err != nil {
		t.Fatalf("AddSource error: %v", err)
	}
	urlSrcID := findSourceID(afterURL, "https://example.com/a")
	if _, err := sourceSvc.ReplaceSource(ctx, fileSrcID, spare); err != nil {
		t.Fatalf("ReplaceSource error: %v", err)
	}
	if _, err := sourceSvc.ReplaceSource(ctx, urlSrcID, "https://example.com/b"); err != nil {
		t.Fatalf("ReplaceSource error: %v", err)
	}
	view, err := resourceSvc.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: primary})
	if err != nil {
		t.Fatalf("CreateResource error: %v", err)
	}
	if _, err := sourceSvc.RemoveSource(ctx, fileSrcID); err != nil {
		t.Fatalf("RemoveSource error: %v", err)
	}
	if err := resourceSvc.DeleteResource(ctx, view.Resource.ID); err != nil {
		t.Fatalf("DeleteResource error: %v", err)
	}

	if got := sync.count(); got != 7 {
		t.Fatalf("expected 7 index resyncs, got %d", got)
	}
}

// 三态必须可区分：权限错误不等于文件消失，目录/管道不是可服务文件。
func TestClassifyFileStat(t *testing.T) {
	directory := t.TempDir()
	dirInfo, err := os.Stat(directory)
	if err != nil {
		t.Fatalf("stat directory: %v", err)
	}
	present := filepath.Join(directory, "here.txt")
	writeFixture(t, present)
	fileInfo, err := os.Stat(present)
	if err != nil {
		t.Fatalf("stat file: %v", err)
	}

	for _, test := range []struct {
		name string
		err  error
		info os.FileInfo
		want FileServability
	}{
		{name: "absent", err: &fs.PathError{Op: "stat", Path: present, Err: fs.ErrNotExist}, want: FileDefinitelyUnavailable},
		{name: "directory", info: dirInfo, want: FileDefinitelyUnavailable},
		{name: "permission", err: &fs.PathError{Op: "stat", Path: present, Err: fs.ErrPermission}, want: FileInconclusive},
		{name: "io error", err: &fs.PathError{Op: "stat", Path: present, Err: syscall.EIO}, want: FileInconclusive},
		{name: "regular file", info: fileInfo, want: FileServable},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := ClassifyFileStat(test.err, test.info); got != test.want {
				t.Fatalf("expected %v, got %v", test.want, got)
			}
		})
	}
}

func TestProbeFileServabilityReportsSizeOnlyWhenServable(t *testing.T) {
	directory := t.TempDir()
	present := filepath.Join(directory, "here.txt")
	writeFixture(t, present)

	if verdict, size := ProbeFileServability(present); verdict != FileServable || size == nil {
		t.Fatalf("expected servable with size, got %v %v", verdict, size)
	}
	if verdict, size := ProbeFileServability(directory); verdict != FileDefinitelyUnavailable || size != nil {
		t.Fatalf("expected directory unavailable, got %v %v", verdict, size)
	}
	if verdict, _ := ProbeFileServability(filepath.Join(directory, "gone.txt")); verdict != FileDefinitelyUnavailable {
		t.Fatalf("expected absent unavailable, got %v", verdict)
	}
}

type recordingIndexSync struct {
	calls int
}

func (s *recordingIndexSync) RequestSync() {
	s.calls++
}

func (s *recordingIndexSync) count() int { return s.calls }

func TestRefreshSource_NetworkErrorPreservesAvailabilityAndRecoversViaProxy(t *testing.T) {
	// 1. 网络层 RST 不覆盖已有 available=true 为 false，返回 ProbeOutcomeInconclusive。
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer ln.Close()
	go func() {
		for {
			conn, acceptErr := ln.Accept()
			if acceptErr != nil {
				return
			}
			if tc, ok := conn.(*net.TCPConn); ok {
				_ = tc.SetLinger(0)
			}
			_ = conn.Close()
		}
	}()

	db := openAvailabilityDB(t)
	seedSource(t, db, "src-rst", storage.SourceTypeURL, "http://"+ln.Addr().String()+"/", true, true, `{"title":"SavedTitle"}`)
	lib := NewLibrary(db, remote.NewFetcher())

	res, err := lib.RefreshSource(context.Background(), "src-rst")
	if err != nil {
		t.Fatalf("RefreshSource(rst) error: %v", err)
	}
	if res.Outcome != ProbeOutcomeInconclusive || res.Reason != "probe_inconclusive" {
		t.Fatalf("expected inconclusive outcome, got outcome=%q reason=%q", res.Outcome, res.Reason)
	}
	if !res.Available {
		t.Fatalf("expected Available=true to be preserved on network reset, got false")
	}
	srcAfter, err := (storage.SourceStore{}).Get(context.Background(), db.SqlDB(), "src-rst")
	if err != nil || !srcAfter.Available || srcAfter.MetadataJSON != `{"title":"SavedTitle"}` {
		t.Fatalf("expected DB row untouched on inconclusive refresh, got %+v err=%v", srcAfter, err)
	}

	// 2. 明确 404 仍写回 available=false。
	deadSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))
	defer deadSrv.Close()
	seedSource(t, db, "src-404", storage.SourceTypeURL, deadSrv.URL+"/missing", true, true, "")
	res404, err := lib.RefreshSource(context.Background(), "src-404")
	if err != nil {
		t.Fatalf("RefreshSource(404) error: %v", err)
	}
	if res404.Available || res404.Outcome != ProbeOutcomeUnavailable {
		t.Fatalf("expected 404 to persist Available=false, got available=%v outcome=%q", res404.Available, res404.Outcome)
	}

	// 3. MCP RefreshSource 通过代理 + 301 重定向后，先前为 false 的资源可恢复为 available=true，且不改标题与 URL。
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Host + r.URL.Path {
		case "origin.example.test/":
			w.Header().Set("Location", "http://landing.example.test/")
			w.WriteHeader(http.StatusMovedPermanently)
		case "landing.example.test/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<html><head><title>Rotated Landing Page</title></head></html>"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer proxy.Close()

	t.Setenv("HTTP_PROXY", proxy.URL)
	t.Setenv("HTTPS_PROXY", proxy.URL)
	t.Setenv("NO_PROXY", "")

	seedSource(t, db, "src-recover", storage.SourceTypeURL, "http://origin.example.test/", false, true, "")
	lib.SetSafeFetcher(remote.NewSSRFSafeFetcherWithProxy(2*time.Second, remote.DynamicEnvProxy))

	recovered, err := lib.RefreshSource(context.Background(), "src-recover", WithOrigin(MutationOriginMCP))
	if err != nil {
		t.Fatalf("RefreshSource(MCP recover) error: %v", err)
	}
	if !recovered.Available || recovered.Outcome != ProbeOutcomeAvailable {
		t.Fatalf("expected recovered Available=true, got available=%v outcome=%q reason=%q", recovered.Available, recovered.Outcome, recovered.Reason)
	}
	if recovered.Resource.Resource.Title != "resource-src-recover" {
		t.Fatalf("expected resource title untouched, got %q", recovered.Resource.Resource.Title)
	}
	if recovered.Resource.Sources[0].Location != "http://origin.example.test/" {
		t.Fatalf("expected source location untouched after 301 redirect, got %q", recovered.Resource.Sources[0].Location)
	}
}

func TestApplyURLAvailabilityReportsFlipAndGuards(t *testing.T) {
	db := openAvailabilityDB(t)
	seedSource(t, db, "url-flip", storage.SourceTypeURL, "https://example.com/video.mp4", true, true, "")
	svc := NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	// 1. 位置漂移保护：expectedLocation 不匹配时静默 no-op
	change, err := svc.ApplyURLAvailability(ctx, "url-flip", "https://example.com/old.mp4", time.Now().UnixMilli(), false)
	if err != nil || change != nil {
		t.Fatalf("expected no-op on drifted location, got change=%+v err=%v", change, err)
	}
	if !readSource(t, db, "url-flip").Available {
		t.Fatal("expected availability unchanged after location drift")
	}

	// 2. 时序防回退保护：observedAt 早于库内 updated_at 时静默 no-op
	storedBefore := readSource(t, db, "url-flip")
	change, err = svc.ApplyURLAvailability(ctx, "url-flip", "https://example.com/video.mp4", storedBefore.UpdatedAt-1, false)
	if err != nil || change != nil {
		t.Fatalf("expected no-op on stale observedAt, got change=%+v err=%v", change, err)
	}
	if !readSource(t, db, "url-flip").Available {
		t.Fatal("expected availability unchanged after stale observedAt")
	}

	// 3. 合法翻转：落库为 false 并返回 URL 变更载荷（SizeBytes 为 nil）
	change, err = svc.ApplyURLAvailability(ctx, "url-flip", "https://example.com/video.mp4", storedBefore.UpdatedAt, false)
	if err != nil || change == nil {
		t.Fatalf("expected real flip, got change=%+v err=%v", change, err)
	}
	if change.Type != storage.SourceTypeURL || change.Available || change.SizeBytes != nil {
		t.Fatalf("unexpected url availability change: %+v", change)
	}
	if readSource(t, db, "url-flip").Available {
		t.Fatal("expected persisted available=false")
	}

	// 4. 幂等：重复写入相同状态返回 nil, nil
	change, err = svc.ApplyURLAvailability(ctx, "url-flip", "https://example.com/video.mp4", time.Now().UnixMilli(), false)
	if err != nil || change != nil {
		t.Fatalf("expected idempotent no-op, got change=%+v err=%v", change, err)
	}

	// 5. 不存在的源静默返回 nil, nil
	change, err = svc.ApplyURLAvailability(ctx, "url-missing", "https://example.com/x.mp4", time.Now().UnixMilli(), false)
	if err != nil || change != nil {
		t.Fatalf("expected nil for missing url source, got change=%+v err=%v", change, err)
	}

	// 6. 非 URL 源返回 ErrOnlyURLSourceRefreshable
	seedSource(t, db, "file-src", storage.SourceTypeFile, filepath.Join(t.TempDir(), "a.mp4"), true, true, "")
	if _, err := svc.ApplyURLAvailability(ctx, "file-src", "", 0, false); !errors.Is(err, ErrOnlyURLSourceRefreshable) {
		t.Fatalf("expected ErrOnlyURLSourceRefreshable, got %v", err)
	}
}
