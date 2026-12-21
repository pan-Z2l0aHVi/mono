package settings

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func newTestService(t *testing.T) (*Service, *Store) {
	t.Helper()
	store, _ := newTestStore(t)
	return NewService(store, Defaults(), nil), store
}

func ptr[T any](value T) *T {
	return &value
}

func TestGetSettingsReturnsNormalizedSnapshot(t *testing.T) {
	service, _ := newTestService(t)

	snapshot := service.GetSettings(context.Background())

	if snapshot.Appearance != AppearanceSystem || snapshot.Accent != defaultAccent {
		t.Fatalf("expected defaults, got %#v", snapshot)
	}
	if len(snapshot.Presets) == 0 {
		t.Fatal("expected the palette to ship with the snapshot")
	}
	if len(snapshot.Appearances) != 3 {
		t.Fatalf("expected three appearances, got %v", snapshot.Appearances)
	}
	if snapshot.Zoom != defaultZoom {
		t.Fatalf("expected the default zoom of %d, got %d", defaultZoom, snapshot.Zoom)
	}
	if len(snapshot.ZoomPresets) != len(zoomPresets) {
		t.Fatalf("expected the zoom presets to ship with the snapshot, got %v", snapshot.ZoomPresets)
	}
	if snapshot.Warnings == nil {
		t.Fatal("expected an empty, non-nil warnings slice so the frontend can iterate unconditionally")
	}
}

// 启动期警告只送一次：界面拿到之后再次读取设置不该重复弹同一条提示。
func TestStartupWarningsAreDeliveredOnce(t *testing.T) {
	store, _ := newTestStore(t)
	service := NewService(store, Defaults(), []string{"设置文件损坏"})

	if got := service.GetSettings(context.Background()); len(got.Warnings) != 1 {
		t.Fatalf("expected the warning on the first read, got %v", got.Warnings)
	}
	if got := service.GetSettings(context.Background()); len(got.Warnings) != 0 {
		t.Fatalf("expected the warning to be consumed, got %v", got.Warnings)
	}
}

func TestUpdateSettingsPersistsAndPushes(t *testing.T) {
	service, store := newTestService(t)
	var pushed []Snapshot
	service.SetEmitter(func(snapshot Snapshot) { pushed = append(pushed, snapshot) })
	var notified []Settings
	service.OnChange(func(next Settings) { notified = append(notified, next) })

	snapshot, err := service.UpdateSettings(context.Background(), SettingsPatch{
		Appearance:    ptr(AppearanceDark),
		ReducedMotion: ptr(true),
	})
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if snapshot.Appearance != AppearanceDark || !snapshot.ReducedMotion {
		t.Fatalf("unexpected snapshot: %#v", snapshot)
	}
	if len(pushed) != 1 || pushed[0].Appearance != AppearanceDark {
		t.Fatalf("expected exactly one pushed snapshot, got %#v", pushed)
	}
	if len(notified) != 1 || notified[0].Appearance != AppearanceDark {
		t.Fatalf("expected exactly one listener call, got %#v", notified)
	}

	loaded, _ := store.Load()
	if loaded.Appearance != AppearanceDark || !loaded.ReducedMotion {
		t.Fatalf("expected the change to be persisted, got %#v", loaded)
	}
}

// 指针判据的意义：把布尔设置显式改回 false 必须真的落库，不能被当成「没传这个字段」。
func TestUpdateSettingsClearsBooleanExplicitly(t *testing.T) {
	store, _ := newTestStore(t)
	service := NewService(store, Settings{Appearance: AppearanceSystem, Accent: defaultAccent, ReducedMotion: true}, nil)

	if _, err := service.UpdateSettings(context.Background(), SettingsPatch{ReducedMotion: ptr(false)}); err != nil {
		t.Fatalf("update: %v", err)
	}

	loaded, _ := store.Load()
	if loaded.ReducedMotion {
		t.Fatal("expected reducedMotion to be cleared")
	}
}

// 没有实际变化时既不推送也不通知：菜单不该因为一次空 patch 被重建。
func TestUpdateSettingsWithoutChangeDoesNotNotify(t *testing.T) {
	service, _ := newTestService(t)
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })
	notified := 0
	service.OnChange(func(Settings) { notified++ })

	if _, err := service.UpdateSettings(context.Background(), SettingsPatch{Appearance: ptr(AppearanceSystem)}); err != nil {
		t.Fatalf("update: %v", err)
	}

	if pushed != 0 || notified != 0 {
		t.Fatalf("expected no fan-out for an unchanged update, got pushed=%d notified=%d", pushed, notified)
	}
}

// 保存失败要回滚内存状态：界面读到的设置必须与磁盘上的最后一份一致，
// 否则用户下次启动会看到设置「自己变回去了」。
func TestUpdateSettingsRollsBackOnSaveFailure(t *testing.T) {
	store, path := newTestStore(t)
	service := NewService(store, Defaults(), nil)
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })

	// 把目录换成一个普通文件，后续写入必然失败。
	if err := os.RemoveAll(filepath.Dir(path)); err != nil {
		t.Fatalf("remove dir: %v", err)
	}
	if err := os.WriteFile(filepath.Dir(path), []byte("blocker"), 0o600); err != nil {
		t.Fatalf("write blocker: %v", err)
	}

	_, err := service.UpdateSettings(context.Background(), SettingsPatch{Appearance: ptr(AppearanceDark)})
	if err == nil {
		t.Fatal("expected the save to fail")
	}
	if pushed != 0 {
		t.Fatalf("expected no push on failure, got %d", pushed)
	}
	if got := service.GetSettings(context.Background()); got.Appearance != AppearanceSystem {
		t.Fatalf("expected the in-memory state to roll back, got %q", got.Appearance)
	}
}

func TestUpdateSettingsRejectsValueOutsideWhitelist(t *testing.T) {
	service, _ := newTestService(t)

	snapshot, err := service.UpdateSettings(context.Background(), SettingsPatch{Accent: ptr("#123456")})
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if snapshot.Accent != defaultAccent {
		t.Fatalf("expected the accent to fall back to the default, got %q", snapshot.Accent)
	}

	snapshot, err = service.UpdateSettings(context.Background(), SettingsPatch{Zoom: ptr(95)})
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if snapshot.Zoom != defaultZoom {
		t.Fatalf("expected the zoom to fall back to the default, got %d", snapshot.Zoom)
	}
}

// 菜单的放大 / 缩小只在档位之间步进：到端点停住，不越界也不回绕；每次改档都落盘。
func TestZoomStepsClampAtPresetBounds(t *testing.T) {
	service, store := newTestService(t)

	for _, step := range []struct {
		name string
		run  func() (Snapshot, error)
		want int
	}{
		{"in", func() (Snapshot, error) { return service.ZoomIn(context.Background()) }, 110},
		{"in", func() (Snapshot, error) { return service.ZoomIn(context.Background()) }, 120},
		{"in at max", func() (Snapshot, error) { return service.ZoomIn(context.Background()) }, 120},
		{"out", func() (Snapshot, error) { return service.ZoomOut(context.Background()) }, 110},
		{"out", func() (Snapshot, error) { return service.ZoomOut(context.Background()) }, 100},
		{"out", func() (Snapshot, error) { return service.ZoomOut(context.Background()) }, 90},
		{"out at min", func() (Snapshot, error) { return service.ZoomOut(context.Background()) }, 90},
		{"reset", func() (Snapshot, error) { return service.ZoomReset(context.Background()) }, defaultZoom},
	} {
		snapshot, err := step.run()
		if err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		if snapshot.Zoom != step.want {
			t.Fatalf("%s: expected zoom %d, got %d", step.name, step.want, snapshot.Zoom)
		}
		if loaded, _ := store.Load(); loaded.Zoom != step.want {
			t.Fatalf("%s: expected zoom %d to be persisted, got %d", step.name, step.want, loaded.Zoom)
		}
	}
}

func TestMinimizeToTrayOnCloseReflectsAndPersistsState(t *testing.T) {
	service, store := newTestService(t)

	if service.MinimizeToTrayOnCloseEnabled() {
		t.Fatal("expected minimizeToTrayOnClose to start disabled")
	}
	snapshot, err := service.UpdateSettings(context.Background(), SettingsPatch{MinimizeToTrayOnClose: ptr(true)})
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if !snapshot.MinimizeToTrayOnClose || !service.MinimizeToTrayOnCloseEnabled() {
		t.Fatalf("expected minimizeToTrayOnClose to be enabled, got snapshot=%#v", snapshot)
	}
	if loaded, _ := store.Load(); !loaded.MinimizeToTrayOnClose {
		t.Fatalf("expected minimizeToTrayOnClose to be persisted, got %#v", loaded)
	}
	snapshot, err = service.UpdateSettings(context.Background(), SettingsPatch{MinimizeToTrayOnClose: ptr(false)})
	if err != nil {
		t.Fatalf("clear: %v", err)
	}
	if snapshot.MinimizeToTrayOnClose || service.MinimizeToTrayOnCloseEnabled() {
		t.Fatalf("expected minimizeToTrayOnClose to be cleared, got snapshot=%#v", snapshot)
	}
}

func TestOnChangeUnsubscribe(t *testing.T) {
	service, _ := newTestService(t)
	notified := 0
	unsubscribe := service.OnChange(func(Settings) { notified++ })

	if _, err := service.UpdateSettings(context.Background(), SettingsPatch{ReducedMotion: ptr(true)}); err != nil {
		t.Fatalf("update: %v", err)
	}
	unsubscribe()
	if _, err := service.UpdateSettings(context.Background(), SettingsPatch{ReducedMotion: ptr(false)}); err != nil {
		t.Fatalf("update: %v", err)
	}

	if notified != 1 {
		t.Fatalf("expected one notification before unsubscribing, got %d", notified)
	}
}

/*
 * 托盘同步监听器会在回调里回读设置（如 MinimizeToTrayOnCloseEnabled）；回读若撞上 UpdateSettings 持有的锁，
 * 就是一次自死锁。这条用例把那次回读做进去，并在有限时间内完成——
 * 没有超时机制时它表现为整个测试卡死，因此这里是「跑不完」而不是「断言失败」。
 */
func TestChangeListenerCanReadSettingsBack(t *testing.T) {
	service, _ := newTestService(t)
	service.OnChange(func(settings Settings) {
		_ = service.MinimizeToTrayOnCloseEnabled()
	})

	done := make(chan struct{})
	go func() {
		defer close(done)
		if _, err := service.UpdateSettings(context.Background(), SettingsPatch{MinimizeToTrayOnClose: ptr(true)}); err != nil {
			t.Errorf("update: %v", err)
		}
	}()

	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("UpdateSettings deadlocked: the change listener could not read settings back")
	}
}

func TestUpdateSettingsAutoLaunchAndAutoCheckUpdates(t *testing.T) {
	service, store := newTestService(t)
	var applied []bool
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied = append(applied, enabled)
		return nil
	})

	snap, err := service.UpdateSettings(context.Background(), SettingsPatch{
		AutoLaunch:       ptr(true),
		AutoCheckUpdates: ptr(true),
	})
	if err != nil {
		t.Fatalf("update failed: %v", err)
	}
	if !snap.AutoLaunch || !snap.AutoCheckUpdates {
		t.Fatalf("expected both flags enabled, got %+v", snap)
	}
	if len(applied) != 1 || !applied[0] {
		t.Fatalf("expected applier called once with true, got %v", applied)
	}

	loaded, _ := store.Load()
	if !loaded.AutoLaunch || !loaded.AutoCheckUpdates {
		t.Fatalf("expected persisted flags, got %+v", loaded)
	}
}

func TestUpdateSettingsAutoLaunchApplierFailureAbortsPersistence(t *testing.T) {
	service, store := newTestService(t)
	service.SetAutoLaunchApplier(func(enabled bool) error {
		return errors.New("permission denied")
	})

	snap, err := service.UpdateSettings(context.Background(), SettingsPatch{
		AutoLaunch: ptr(true),
	})
	if err == nil {
		t.Fatal("expected error when auto-launch applier fails")
	}
	if snap.AutoLaunch {
		t.Fatal("expected snapshot autoLaunch to stay false on applier error")
	}
	loaded, _ := store.Load()
	if loaded.AutoLaunch {
		t.Fatal("expected persisted autoLaunch to stay false on applier error")
	}
}

func TestUpdateSettingsAutoLaunchRollsBackOnSaveFailure(t *testing.T) {
	store, path := newTestStore(t)
	initial := Defaults()
	initial.Appearance = AppearanceDark
	if err := store.Save(initial); err != nil {
		t.Fatalf("seed initial settings: %v", err)
	}
	service := NewService(store, initial, nil)
	var applied []bool
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied = append(applied, enabled)
		return nil
	})

	// 将临时文件路径占为非空目录，使 store.Save 写中转文件失败而正式 settings.json 保持可读，
	// 以便后续真实读回磁盘文件验证持久化内容未被改写。
	tmpDir := TempPath(path)
	if err := os.Mkdir(tmpDir, 0o755); err != nil {
		t.Fatalf("create temp blocker dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tmpDir, "keep"), []byte("x"), 0o600); err != nil {
		t.Fatalf("populate temp blocker dir: %v", err)
	}

	snap, err := service.UpdateSettings(context.Background(), SettingsPatch{
		AutoLaunch: ptr(true),
	})
	if err == nil {
		t.Fatal("expected save failure")
	}
	if len(applied) != 2 || !applied[0] || applied[1] {
		t.Fatalf("expected applier sequence [true, false], got %v", applied)
	}
	if snap.AutoLaunch || service.CurrentSettings().AutoLaunch {
		t.Fatalf("expected in-memory autoLaunch to stay false, got snap=%v current=%v", snap.AutoLaunch, service.CurrentSettings().AutoLaunch)
	}
	loaded, warnings := store.Load()
	if len(warnings) != 0 {
		t.Fatalf("expected persisted settings file to remain readable without warnings, got %v", warnings)
	}
	if loaded.Appearance != AppearanceDark || loaded.AutoLaunch {
		t.Fatalf("expected persisted settings unchanged (appearance=dark, autoLaunch=false), got %+v", loaded)
	}
}

func TestUpdateSettingsAutoLaunchUnchangedSkipsApplier(t *testing.T) {
	service, _ := newTestService(t)
	var applied []bool
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied = append(applied, enabled)
		return nil
	})

	// 修改其他设置或以相同值 patch AutoLaunch 时不应触发 OS 自启同步。
	if _, err := service.UpdateSettings(context.Background(), SettingsPatch{
		AutoCheckUpdates: ptr(true),
		AutoLaunch:       ptr(false),
	}); err != nil {
		t.Fatalf("update failed: %v", err)
	}
	if len(applied) != 0 {
		t.Fatalf("expected applier not to be called when autoLaunch is unchanged, got %v", applied)
	}
}

func TestUpdateSettingsAutoLaunchApplierDoesNotBlockReads(t *testing.T) {
	service, _ := newTestService(t)
	inApplier := make(chan struct{})
	release := make(chan struct{})
	service.SetAutoLaunchApplier(func(enabled bool) error {
		close(inApplier)
		<-release
		return nil
	})

	done := make(chan error, 1)
	go func() {
		_, err := service.UpdateSettings(context.Background(), SettingsPatch{AutoLaunch: ptr(true)})
		done <- err
	}()

	select {
	case <-inApplier:
	case err := <-done:
		t.Fatalf("update returned before invoking autoLaunchApplier (err=%v)", err)
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for autoLaunchApplier to be invoked")
	}

	readDone := make(chan struct{})
	go func() {
		_ = service.MinimizeToTrayOnCloseEnabled()
		_ = service.CurrentSettings()
		close(readDone)
	}()

	select {
	case <-readDone:
	case <-time.After(time.Second):
		close(release)
		t.Fatal("read methods blocked while autoLaunchApplier was running")
	}
	close(release)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("update failed: %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for UpdateSettings to complete")
	}
}

func TestSkippedUpdateVersionPersistsNormalizesAndDoesNotBroadcast(t *testing.T) {
	service, store := newTestService(t)
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })
	notified := 0
	service.OnChange(func(Settings) { notified++ })

	if got := service.SkippedUpdateVersion(); got != "" {
		t.Fatalf("expected empty default skippedUpdateVersion, got %q", got)
	}

	if err := service.SetSkippedUpdateVersion(" v1.2.3 "); err != nil {
		t.Fatalf("set skipped version: %v", err)
	}
	if got := service.SkippedUpdateVersion(); got != "1.2.3" {
		t.Fatalf("expected normalized skipped version 1.2.3, got %q", got)
	}
	if loaded, _ := store.Load(); loaded.SkippedUpdateVersion != "1.2.3" {
		t.Fatalf("expected persisted skippedUpdateVersion 1.2.3, got %q", loaded.SkippedUpdateVersion)
	}
	if pushed != 0 || notified != 0 {
		t.Fatalf("expected no broadcast/listeners for skippedUpdateVersion, got pushed=%d notified=%d", pushed, notified)
	}

	if err := service.SetSkippedUpdateVersion("not-a-semver"); err != nil {
		t.Fatalf("set invalid skipped version: %v", err)
	}
	if got := service.SkippedUpdateVersion(); got != "" {
		t.Fatalf("expected invalid version normalized to empty, got %q", got)
	}
}

func TestVideoThumbnailRandomFrameReflectsAndPersistsState(t *testing.T) {
	service, store := newTestService(t)

	if service.GetSettings(context.Background()).VideoThumbnailRandomFrame {
		t.Fatal("expected videoThumbnailRandomFrame to start disabled")
	}
	var lastNotified bool
	service.OnChange(func(next Settings) {
		lastNotified = next.VideoThumbnailRandomFrame
	})

	snapshot, err := service.UpdateSettings(context.Background(), SettingsPatch{VideoThumbnailRandomFrame: ptr(true)})
	if err != nil {
		t.Fatalf("update: %v", err)
	}
	if !snapshot.VideoThumbnailRandomFrame || !lastNotified {
		t.Fatalf("expected videoThumbnailRandomFrame to be enabled, got snapshot=%#v notified=%v", snapshot, lastNotified)
	}
	if loaded, _ := store.Load(); !loaded.VideoThumbnailRandomFrame {
		t.Fatalf("expected videoThumbnailRandomFrame to be persisted, got %#v", loaded)
	}

	snapshot, err = service.UpdateSettings(context.Background(), SettingsPatch{VideoThumbnailRandomFrame: ptr(false)})
	if err != nil {
		t.Fatalf("clear: %v", err)
	}
	if snapshot.VideoThumbnailRandomFrame || lastNotified {
		t.Fatalf("expected videoThumbnailRandomFrame to be cleared, got snapshot=%#v notified=%v", snapshot, lastNotified)
	}
}
