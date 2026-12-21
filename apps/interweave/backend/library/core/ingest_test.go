package core

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// 10 秒预算（AGENTS.md「Source 可用性」）只存在于 ingestBudget：全部 URL 纳入与刷新路径都经 probe 共享它。
func TestIngestBudgetIsSingleClock(t *testing.T) {
	if ingestBudget != 10*time.Second {
		t.Fatalf("expected the 10s ingest budget from AGENTS.md, got %v", ingestBudget)
	}
}

// 文件探测只做轻量 stat：结果只决定 available，默认标题取文件名（AGENTS.md「Resource 标题」）。
func TestProbeFileAvailability(t *testing.T) {
	ing := &ingestion{}
	ctx := context.Background()

	dir := t.TempDir()
	missing := filepath.Join(dir, "absent.txt")
	outcome, err := ing.probe(ctx, missing, storage.SourceTypeFile, nil, 0)
	if err != nil {
		t.Fatalf("unexpected probe error: %v", err)
	}
	if outcome.available() {
		t.Errorf("expected absent file to be unavailable, got %+v", outcome)
	}
	if outcome.defaultTitle != "absent.txt" {
		t.Errorf("expected file name as default title, got %q", outcome.defaultTitle)
	}

	present := filepath.Join(dir, "present.txt")
	if err := os.WriteFile(present, []byte("x"), 0o644); err != nil {
		t.Fatalf("failed to write fixture: %v", err)
	}
	outcome, err = ing.probe(ctx, present, storage.SourceTypeFile, nil, 0)
	if err != nil {
		t.Fatalf("unexpected probe error: %v", err)
	}
	if !outcome.available() {
		t.Errorf("expected present file to be available, got %+v", outcome)
	}
	if outcome.defaultTitle != "present.txt" {
		t.Errorf("expected file name as default title, got %q", outcome.defaultTitle)
	}
}

// stat 成功但不是常规文件（目录、管道）时媒体请求必然无法服务，纳入时就不能记为可用。
func TestProbeFileRejectsNonRegularFiles(t *testing.T) {
	ing := &ingestion{}
	ctx := context.Background()
	dir := t.TempDir()

	if outcome, err := ing.probe(ctx, dir, storage.SourceTypeFile, nil, 0); err != nil || outcome.available() {
		t.Errorf("expected directory to be unavailable without error, got %+v, err=%v", outcome, err)
	}

	fifo := filepath.Join(dir, "pipe")
	if err := syscall.Mkfifo(fifo, 0o644); err != nil {
		t.Fatalf("failed to create fifo: %v", err)
	}
	if outcome, err := ing.probe(ctx, fifo, storage.SourceTypeFile, nil, 0); err != nil || outcome.available() {
		t.Errorf("expected fifo to be unavailable without error, got %+v, err=%v", outcome, err)
	}
}

// URL 探测失败不视为错误：仍产出 available=false、hostname 回退标题与空元数据。
func TestProbeURLFailureFallsBackToHostname(t *testing.T) {
	ing := &ingestion{fetcher: remote.NewFetcher()}

	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer bad.Close()

	location, err := normalize.URL(bad.URL)
	if err != nil {
		t.Fatalf("normalize.URL error: %v", err)
	}
	outcome, err := ing.probe(context.Background(), location, storage.SourceTypeURL, nil, 0)
	if err != nil {
		t.Fatalf("unexpected probe error: %v", err)
	}
	if outcome.available() {
		t.Errorf("expected 500 response to be unavailable, got %+v", outcome)
	}
	parsed, _ := url.Parse(location)
	if outcome.defaultTitle != parsed.Hostname() {
		t.Errorf("expected hostname fallback title %q, got %q", parsed.Hostname(), outcome.defaultTitle)
	}
	if outcome.metadataJSON != "" {
		t.Errorf("expected no metadata on failed fetch, got %q", outcome.metadataJSON)
	}
}

// probe 必须真正应用 ingestBudget：挂起的服务器应在预算内返回 available=false。
// 若删除 probe 的 context.WithTimeout，本测试会退化为等满 fetcher 客户端超时而失败。
func TestProbeURLRespectsIngestBudget(t *testing.T) {
	origBudget := ingestBudget
	ingestBudget = 100 * time.Millisecond
	t.Cleanup(func() { ingestBudget = origBudget })

	ing := &ingestion{fetcher: remote.NewFetcher()}

	hanging := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		// 挂起上限由本用例装进去的预算推导：它的职责只是「远长于任何预算」，
		// 写死 30s 就成了第二个数字，预算上调时这个假服务器会提前应答。
		case <-time.After(20 * ingestBudget):
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer hanging.Close()

	location, err := normalize.URL(hanging.URL)
	if err != nil {
		t.Fatalf("normalize.URL error: %v", err)
	}
	start := time.Now()
	outcome, err := ing.probe(context.Background(), location, storage.SourceTypeURL, nil, 0)
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("unexpected probe error: %v", err)
	}
	if outcome.available() {
		t.Errorf("expected hanging server to be unavailable, got %+v", outcome)
	}
	if elapsed > 5*time.Second {
		t.Fatalf("probe took %v; ingest budget was not applied to the fetch", elapsed)
	}
}
