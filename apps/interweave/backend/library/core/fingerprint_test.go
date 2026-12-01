package core

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func seedFileSource(t *testing.T, db *storage.DB, id, location string) {
	t.Helper()
	// 两条语句分开执行：多语句 Exec 的参数按语句各自从头绑定，混用会错位。
	if _, err := db.SqlDB().Exec(`INSERT INTO resources VALUES (?, 'title','',0,0)`, id); err != nil {
		t.Fatal(err)
	}
	if _, err := db.SqlDB().Exec(`INSERT INTO sources VALUES (?,?,'file',?,1,0,0,'',0,0)`, id, id, location); err != nil {
		t.Fatal(err)
	}
}

func newRecorderFixture(t *testing.T, location string) (*FingerprintRecorder, *storage.DB) {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "library.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if _, err := db.SqlDB().Exec(`INSERT INTO resources VALUES ('r','title','',0,0); INSERT INTO sources VALUES ('s','r','file',?,1,1,0,'',0,0)`, location); err != nil {
		t.Fatal(err)
	}
	recorder := newFingerprintRecorder(db)
	t.Cleanup(recorder.Stop)
	return recorder, db
}

func waitForHash(t *testing.T, recorder *FingerprintRecorder, want string) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if state, err := recorder.Get(context.Background(), "s"); err == nil && state.Hash == want {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	state, _ := recorder.Get(context.Background(), "s")
	t.Fatalf("expected hash %q, got %+v", want, state)
}

func TestFingerprintRecorderSnapshotsAndHashes(t *testing.T) {
	file := filepath.Join(t.TempDir(), "a.txt")
	if err := os.WriteFile(file, []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	recorder, _ := newRecorderFixture(t, file)

	recorder.Record("s", file)
	state, err := recorder.Get(context.Background(), "s")
	if err != nil {
		t.Fatal(err)
	}
	if state.Size != 5 {
		t.Fatalf("expected synchronous attribute snapshot, got %+v", state)
	}
	want, err := hashFile(context.Background(), file)
	if err != nil {
		t.Fatal(err)
	}
	waitForHash(t, recorder, want)
}

func TestFingerprintRecorderSkipsNonServable(t *testing.T) {
	dir := t.TempDir()
	recorder, _ := newRecorderFixture(t, dir)

	recorder.Record("s", dir)
	state, err := recorder.Get(context.Background(), "s")
	if err != nil {
		t.Fatal(err)
	}
	if state != (fileFingerprint{}) {
		t.Fatalf("expected no fingerprint for a directory, got %+v", state)
	}
}

func TestFingerprintRecorderAbortsHashWhenFileChangedMidway(t *testing.T) {
	file := filepath.Join(t.TempDir(), "a.txt")
	if err := os.WriteFile(file, []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	recorder, _ := newRecorderFixture(t, file)
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	stale := fingerprintInfo(file, info)
	if err := recorder.db.WithTx(context.Background(), func(tx *sql.Tx) error {
		return recorder.store.Upsert(context.Background(), tx, "s", file, stale)
	}); err != nil {
		t.Fatal(err)
	}
	// 记录之后文件被改写：按旧属性算出的 hash 不得落库。
	if err := os.WriteFile(file, []byte("hello, changed"), 0o600); err != nil {
		t.Fatal(err)
	}

	recorder.hashIfStillCurrent(context.Background(), "s", file, stale)
	state, err := recorder.Get(context.Background(), "s")
	if err != nil {
		t.Fatal(err)
	}
	if state.Hash != "" {
		t.Fatalf("expected aborted hash, got %+v", state)
	}
}

// 冷启动预过滤：位置未变、属性一致且已有 hash 的文件不得再被哈希或写库。
// 用「故意写坏的 hash 在回填后原样保留」做证明：若回填重算，7 列 CAS 会把
// 正确 hash 原子写回，断言立刻变红；空 hash 与无记录的文件则必须被补齐，
// 证明预过滤没有把需要处理的文件一并跳过。
func TestBackfillSkipsUnchangedFilesWithoutRehashing(t *testing.T) {
	ctx := context.Background()
	db, err := storage.Open(filepath.Join(t.TempDir(), "library.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	folder := t.TempDir()
	makeFile := func(name, content string) (string, fileFingerprint) {
		t.Helper()
		path := filepath.Join(folder, name)
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		return path, fingerprintInfo(path, info)
	}
	frozenPath, frozenState := makeFile("frozen.txt", "unchanged and already hashed")
	freshPath, freshState := makeFile("fresh.txt", "recorded but never hashed")
	newPath, _ := makeFile("new.txt", "no record at all")

	seedFileSource(t, db, "s_frozen", frozenPath)
	seedFileSource(t, db, "s_fresh", freshPath)
	seedFileSource(t, db, "s_new", newPath)
	if _, err := db.SqlDB().Exec(`INSERT INTO source_fingerprints VALUES ('s_frozen',?,?,?,?,?,'stale-not-real')`,
		frozenPath, frozenState.Size, frozenState.Modified, frozenState.Identity, frozenState.Changed); err != nil {
		t.Fatal(err)
	}
	if _, err := db.SqlDB().Exec(`INSERT INTO source_fingerprints VALUES ('s_fresh',?,?,?,?,?,'')`,
		freshPath, freshState.Size, freshState.Modified, freshState.Identity, freshState.Changed); err != nil {
		t.Fatal(err)
	}

	recorder := newFingerprintRecorder(db)
	recorder.Backfill(ctx)

	frozenGot, err := recorder.Get(ctx, "s_frozen")
	if err != nil {
		t.Fatal(err)
	}
	if frozenGot.Hash != "stale-not-real" || frozenGot.Size != frozenState.Size {
		t.Fatalf("unchanged file must not be re-hashed or rewritten, got %+v", frozenGot)
	}
	freshWant, err := hashFile(ctx, freshPath)
	if err != nil {
		t.Fatal(err)
	}
	freshGot, err := recorder.Get(ctx, "s_fresh")
	if err != nil {
		t.Fatal(err)
	}
	if freshGot.Hash != freshWant {
		t.Fatalf("expected empty-hash record to be filled, got %+v", freshGot)
	}
	newWant, err := hashFile(ctx, newPath)
	if err != nil {
		t.Fatal(err)
	}
	newGot, err := recorder.Get(ctx, "s_new")
	if err != nil {
		t.Fatal(err)
	}
	if newGot.Hash != newWant || newGot.Size != int64(len("no record at all")) {
		t.Fatalf("expected missing record to be created, got %+v", newGot)
	}
}

// 哈希失败（chmod 000 让 os.Open 被拒）的文件仍必须落属性快照：
// 无记录时插入 hash 为空的行，identity 匹配不因读失败而丢失。
func TestBackfillRecordsAttributesWhenHashFails(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignores file mode, hash failure cannot be simulated")
	}
	ctx := context.Background()
	db, err := storage.Open(filepath.Join(t.TempDir(), "library.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	folder := t.TempDir()
	path := filepath.Join(folder, "unreadable.txt")
	if err := os.WriteFile(path, []byte("attributes still matter"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0000); err != nil {
		t.Fatal(err)
	}
	// chmod 会更新 ctime，属性期望值必须在 chmod 之后取，与回填的预过滤 stat 一致。
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	want := fingerprintInfo(path, info)
	seedFileSource(t, db, "s_unreadable", path)

	recorder := newFingerprintRecorder(db)
	recorder.Backfill(ctx)

	got, err := recorder.Get(ctx, "s_unreadable")
	if err != nil {
		t.Fatal(err)
	}
	if got.Hash != "" || got.Size != want.Size || got.Identity != want.Identity || got.Modified != want.Modified {
		t.Fatalf("expected attribute-only row for hash-failed file, want %+v, got %+v", want, got)
	}
}

// 已有记录但磁盘属性已变且哈希失败时，回填必须刷新属性快照并清空旧 hash，
// 不能让旧内容的哈希挂在新属性上，也不能留下陈旧快照。
func TestBackfillRefreshesStaleAttributesWhenHashFails(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignores file mode, hash failure cannot be simulated")
	}
	ctx := context.Background()
	db, err := storage.Open(filepath.Join(t.TempDir(), "library.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	folder := t.TempDir()
	path := filepath.Join(folder, "evolving.txt")
	const oldContent, newContent = "old content v1", "new content that is much longer"
	if err := os.WriteFile(path, []byte(oldContent), 0o600); err != nil {
		t.Fatal(err)
	}
	oldInfo, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	oldState := fingerprintInfo(path, oldInfo)
	seedFileSource(t, db, "s_stale", path)
	if _, err := db.SqlDB().Exec(`INSERT INTO source_fingerprints VALUES ('s_stale',?,?,?,?,?,'old-hash')`,
		path, oldState.Size, oldState.Modified, oldState.Identity, oldState.Changed); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(newContent), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0000); err != nil {
		t.Fatal(err)
	}

	recorder := newFingerprintRecorder(db)
	recorder.Backfill(ctx)

	got, err := recorder.Get(ctx, "s_stale")
	if err != nil {
		t.Fatal(err)
	}
	if got.Hash != "" || got.Size != int64(len(newContent)) {
		t.Fatalf("expected stale record refreshed with new attributes and cleared hash, got %+v", got)
	}
}

func TestFingerprintRecorderCoalescesAndStopsIdempotently(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "coalesce.txt")
	if err := os.WriteFile(file, []byte("v1"), 0o600); err != nil {
		t.Fatal(err)
	}
	recorder, _ := newRecorderFixture(t, file)

	recorder.Record("s", file)
	if err := os.WriteFile(file, []byte("version-two-longer"), 0o600); err != nil {
		t.Fatal(err)
	}
	recorder.Record("s", file)

	want, err := hashFile(context.Background(), file)
	if err != nil {
		t.Fatal(err)
	}
	waitForHash(t, recorder, want)

	// Stop 必须幂等，且停止后不再接受新的后台哈希调度（属性快照仍同步落库）。
	recorder.Stop()
	recorder.Stop()

	if err := os.WriteFile(file, []byte("version-three-after-stop"), 0o600); err != nil {
		t.Fatal(err)
	}
	recorder.Record("s", file)
	state, err := recorder.Get(context.Background(), "s")
	if err != nil {
		t.Fatal(err)
	}
	if state.Size != int64(len("version-three-after-stop")) || state.Hash != "" {
		t.Fatalf("expected synchronous attrs without background hash after Stop, got %+v", state)
	}
}
