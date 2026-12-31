package settings

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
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
	var applied []bool
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied = append(applied, enabled)
		if enabled {
			return errors.New("permission denied")
		}
		return nil
	})

	snap, err := service.UpdateSettings(context.Background(), SettingsPatch{
		AutoLaunch: ptr(true),
	})
	if err == nil {
		t.Fatal("expected error when auto-launch applier fails")
	}
	if len(applied) != 2 || !applied[0] || applied[1] {
		t.Fatalf("expected applier compensation sequence [true, false], got %v", applied)
	}
	if snap.AutoLaunch {
		t.Fatal("expected snapshot autoLaunch to stay false on applier error")
	}
	loaded, _ := store.Load()
	if loaded.AutoLaunch {
		t.Fatal("expected persisted autoLaunch to stay false on applier error")
	}
}

func TestReconcileAutoLaunchSerializesWithSettingsWrite(t *testing.T) {
	store, _ := newTestStore(t)
	initial := Defaults()
	initial.AutoLaunch = true
	if err := store.Save(initial); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, initial, nil)
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	updateApplied := make(chan struct{}, 1)
	var applied []bool
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied = append(applied, enabled)
		if enabled {
			started <- struct{}{}
			<-release
		} else {
			updateApplied <- struct{}{}
		}
		return nil
	})
	// 用 Reconcile(true) 占用 writeMu，同时发起关闭自启的 UpdateSettings；
	// 共享写锁后 UpdateSettings 在释放前不可能执行 applier(false)。
	reconcileDone := make(chan error, 1)
	go func() { reconcileDone <- service.ReconcileAutoLaunch() }()
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("reconcile did not invoke applier")
	}
	updateDone := make(chan error, 1)
	go func() {
		_, err := service.UpdateSettings(context.Background(), SettingsPatch{AutoLaunch: ptr(false)})
		updateDone <- err
	}()
	select {
	case <-updateApplied:
		close(release)
		<-reconcileDone
		<-updateDone
		t.Fatal("UpdateSettings applied while ReconcileAutoLaunch still held writeMu")
	case <-time.After(100 * time.Millisecond):
		// 串行化生效：UpdateSettings 被 writeMu 阻塞，等待 reconcile 释放。
	}
	close(release)
	if err := <-reconcileDone; err != nil {
		t.Fatalf("reconcile failed: %v", err)
	}
	if err := <-updateDone; err != nil {
		t.Fatalf("update failed: %v", err)
	}
	if len(applied) != 2 || !applied[0] || applied[1] {
		t.Fatalf("expected reconcile(true) before update(false), got %v", applied)
	}
	if service.CurrentSettings().AutoLaunch {
		t.Fatal("expected autoLaunch disabled after update")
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

func customizedSettings() Settings {
	return Settings{
		Locale:                    LocaleEn,
		Appearance:                AppearanceDark,
		Accent:                    "#ffbe00",
		ReducedMotion:             true,
		VideoThumbnailRandomFrame: true,
		MinimizeToTrayOnClose:     true,
		AutoLaunch:                true,
		AutoCheckUpdates:          true,
		Zoom:                      120,
		UIFontSize:                18,
		CodeFontSize:              16,
		MCPEnabled:                true,
		MCPPort:                   39000,
	}
}

func TestResetSettingsGeneralRestoresOnlyGeneralDefaults(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	var applied []bool
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied = append(applied, enabled)
		return nil
	})
	var pushed []Snapshot
	service.SetEmitter(func(snapshot Snapshot) { pushed = append(pushed, snapshot) })
	notified := 0
	service.OnChange(func(Settings) { notified++ })

	snapshot, err := service.ResetSettings(context.Background(), []string{"general"})
	if err != nil {
		t.Fatalf("reset general: %v", err)
	}

	if snapshot.Locale != LocaleSystem ||
		snapshot.MinimizeToTrayOnClose ||
		snapshot.AutoLaunch ||
		snapshot.AutoCheckUpdates ||
		snapshot.MCPEnabled ||
		snapshot.MCPPort != defaultMCPPort {
		t.Fatalf("expected general settings reset to defaults, got %#v", snapshot)
	}
	if snapshot.ResolvedLocale != ResolvedLocale(ResolveLocale(LocaleSystem)) {
		t.Fatalf("expected resolved locale for system preference, got %q", snapshot.ResolvedLocale)
	}
	if snapshot.Appearance != AppearanceDark ||
		snapshot.Accent != "#ffbe00" ||
		!snapshot.ReducedMotion ||
		!snapshot.VideoThumbnailRandomFrame ||
		snapshot.Zoom != 120 ||
		snapshot.UIFontSize != 18 ||
		snapshot.CodeFontSize != 16 {
		t.Fatalf("expected appearance settings untouched, got %#v", snapshot)
	}
	if len(applied) != 1 || applied[0] {
		t.Fatalf("expected autoLaunchApplier called once with false, got %v", applied)
	}
	if len(pushed) != 1 || notified != 1 {
		t.Fatalf("expected one broadcast and one listener call, got pushed=%d notified=%d", len(pushed), notified)
	}

	loaded, warnings := store.Load()
	if len(warnings) != 0 {
		t.Fatalf("expected persisted settings to load cleanly, got warnings %v", warnings)
	}
	expected := custom
	expected.Locale = LocaleSystem
	expected.MinimizeToTrayOnClose = false
	expected.AutoLaunch = false
	expected.AutoCheckUpdates = false
	expected.MCPEnabled = false
	expected.MCPPort = defaultMCPPort
	if loaded != expected {
		t.Fatalf("expected persisted settings %#v, got %#v", expected, loaded)
	}
}

func TestResetSettingsAppearanceRestoresOnlyAppearanceDefaults(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	applied := 0
	service.SetAutoLaunchApplier(func(bool) error {
		applied++
		return nil
	})
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })
	notified := 0
	service.OnChange(func(Settings) { notified++ })

	snapshot, err := service.ResetSettings(context.Background(), []string{"appearance"})
	if err != nil {
		t.Fatalf("reset appearance: %v", err)
	}

	if snapshot.Appearance != AppearanceSystem ||
		snapshot.Accent != defaultAccent ||
		snapshot.ReducedMotion ||
		snapshot.VideoThumbnailRandomFrame ||
		snapshot.Zoom != defaultZoom ||
		snapshot.UIFontSize != defaultUIFontSize ||
		snapshot.CodeFontSize != defaultCodeFontSize {
		t.Fatalf("expected appearance settings reset to defaults, got %#v", snapshot)
	}
	if snapshot.Locale != LocaleEn ||
		!snapshot.MinimizeToTrayOnClose ||
		!snapshot.AutoLaunch ||
		!snapshot.AutoCheckUpdates ||
		!snapshot.MCPEnabled ||
		snapshot.MCPPort != 39000 {
		t.Fatalf("expected general settings untouched, got %#v", snapshot)
	}
	if snapshot.ResolvedLocale != ResolvedLocale(ResolveLocale(LocaleEn)) {
		t.Fatalf("expected resolved locale unchanged, got %q", snapshot.ResolvedLocale)
	}
	if applied != 0 {
		t.Fatalf("expected autoLaunchApplier not to run when autoLaunch is unchanged, got %d calls", applied)
	}
	if pushed != 1 || notified != 1 {
		t.Fatalf("expected one broadcast and one listener call, got pushed=%d notified=%d", pushed, notified)
	}

	loaded, _ := store.Load()
	expected := custom
	expected.Appearance = AppearanceSystem
	expected.Accent = defaultAccent
	expected.ReducedMotion = false
	expected.VideoThumbnailRandomFrame = false
	expected.Zoom = defaultZoom
	expected.UIFontSize = defaultUIFontSize
	expected.CodeFontSize = defaultCodeFontSize
	if loaded != expected {
		t.Fatalf("expected persisted settings %#v, got %#v", expected, loaded)
	}
}

func TestResetSettingsRejectsUnknownSection(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })
	notified := 0
	service.OnChange(func(Settings) { notified++ })

	snapshot, err := service.ResetSettings(context.Background(), []string{"library"})
	if err == nil {
		t.Fatal("expected unknown section to be rejected")
	}
	if !strings.Contains(err.Error(), "library") {
		t.Fatalf("expected error to mention the unknown section, got %q", err.Error())
	}
	if snapshot.Locale != LocaleEn || snapshot.MCPPort != 39000 {
		t.Fatalf("expected unchanged snapshot on error, got %#v", snapshot)
	}
	if service.CurrentSettings() != custom {
		t.Fatalf("expected in-memory settings unchanged, got %#v", service.CurrentSettings())
	}
	if loaded, _ := store.Load(); loaded != custom {
		t.Fatalf("expected persisted settings unchanged, got %#v", loaded)
	}
	if pushed != 0 || notified != 0 {
		t.Fatalf("expected no broadcast or listener call on error, got pushed=%d notified=%d", pushed, notified)
	}
}

func TestResetSettingsAutoLaunchFailureAbortsPersistence(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	service.SetAutoLaunchApplier(func(enabled bool) error {
		if !enabled {
			return errors.New("permission denied")
		}
		return nil
	})
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })

	if _, err := service.ResetSettings(context.Background(), []string{"general"}); err == nil {
		t.Fatal("expected autoLaunchApplier failure to abort reset")
	}
	if service.CurrentSettings() != custom {
		t.Fatalf("expected in-memory settings unchanged, got %#v", service.CurrentSettings())
	}
	if loaded, _ := store.Load(); loaded != custom {
		t.Fatalf("expected persisted settings unchanged, got %#v", loaded)
	}
	if pushed != 0 {
		t.Fatalf("expected no broadcast on failure, got %d", pushed)
	}
}

func TestResetSettingsEmptyResetsAllDefaults(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	custom.SkippedUpdateVersion = "1.2.3"
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	applied := 0
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied++
		if enabled {
			t.Fatalf("expected reset all to disable autoLaunch, got %v", enabled)
		}
		return nil
	})
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })

	snapshot, err := service.ResetSettings(context.Background(), nil)
	if err != nil {
		t.Fatalf("reset all: %v", err)
	}
	expected := Defaults()
	expected.SkippedUpdateVersion = custom.SkippedUpdateVersion
	if service.CurrentSettings() != expected {
		t.Fatalf("expected settings reset to %#v, got %#v", expected, service.CurrentSettings())
	}
	if snapshot.Locale != expected.Locale || snapshot.Appearance != expected.Appearance ||
		snapshot.Zoom != expected.Zoom || snapshot.MCPPort != expected.MCPPort {
		t.Fatalf("expected snapshot to reflect all defaults, got %#v", snapshot)
	}
	if loaded, _ := store.Load(); loaded != expected {
		t.Fatalf("expected persisted %#v, got %#v", expected, loaded)
	}
	if applied != 1 || pushed != 1 {
		t.Fatalf("expected one autoLaunch call and one broadcast, got applied=%d pushed=%d", applied, pushed)
	}
}

func TestResetSettingsSupportsMultipleSectionsAndDeduplicates(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	applied := 0
	service.SetAutoLaunchApplier(func(enabled bool) error {
		applied++
		return nil
	})
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })

	snapshot, err := service.ResetSettings(context.Background(), []string{"general", "appearance", "general"})
	if err != nil {
		t.Fatalf("reset multiple sections: %v", err)
	}
	if snapshot.Locale != LocaleSystem || snapshot.Appearance != AppearanceSystem ||
		snapshot.Accent != defaultAccent || snapshot.Zoom != defaultZoom ||
		snapshot.MCPEnabled || snapshot.MCPPort != defaultMCPPort {
		t.Fatalf("expected both sections reset to defaults, got %#v", snapshot)
	}
	if applied != 1 || pushed != 1 {
		t.Fatalf("expected a single update for multiple sections, got applied=%d pushed=%d", applied, pushed)
	}
}

func TestResetSettingsEmptyMatchesExplicitSections(t *testing.T) {
	seed := Settings{
		Locale:                LocaleEn,
		Appearance:            AppearanceDark,
		Accent:                "#ffbe00",
		ReducedMotion:         true,
		MinimizeToTrayOnClose: true,
		AutoCheckUpdates:      true,
		MCPEnabled:            true,
		MCPPort:               39000,
		SkippedUpdateVersion:  "1.2.3",
	}
	storeA, _ := newTestStore(t)
	if err := storeA.Save(seed); err != nil {
		t.Fatal(err)
	}
	serviceA := NewService(storeA, seed, nil)
	if _, err := serviceA.ResetSettings(context.Background(), nil); err != nil {
		t.Fatalf("reset empty: %v", err)
	}
	storeB, _ := newTestStore(t)
	if err := storeB.Save(seed); err != nil {
		t.Fatal(err)
	}
	serviceB := NewService(storeB, seed, nil)
	if _, err := serviceB.ResetSettings(context.Background(), []string{"general", "appearance"}); err != nil {
		t.Fatalf("reset explicit: %v", err)
	}
	if serviceA.CurrentSettings() != serviceB.CurrentSettings() {
		t.Fatalf("empty reset %#v != explicit sections reset %#v", serviceA.CurrentSettings(), serviceB.CurrentSettings())
	}
	if serviceA.CurrentSettings().SkippedUpdateVersion != "1.2.3" {
		t.Fatalf("expected skipped update version preserved, got %q", serviceA.CurrentSettings().SkippedUpdateVersion)
	}
}

func TestResetSettingsRejectsUnknownAmongMultipleWithoutPartialReset(t *testing.T) {
	store, _ := newTestStore(t)
	custom := customizedSettings()
	if err := store.Save(custom); err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	service := NewService(store, custom, nil)
	pushed := 0
	service.SetEmitter(func(Snapshot) { pushed++ })

	snapshot, err := service.ResetSettings(context.Background(), []string{"general", "unknown"})
	if err == nil {
		t.Fatal("expected unknown section among multiple to be rejected")
	}
	if !strings.Contains(err.Error(), "unknown") {
		t.Fatalf("expected error to mention unknown section, got %q", err.Error())
	}
	if snapshot.Locale != LocaleEn || snapshot.MCPPort != 39000 {
		t.Fatalf("expected unchanged snapshot on error, got %#v", snapshot)
	}
	if service.CurrentSettings() != custom {
		t.Fatalf("expected in-memory settings unchanged, got %#v", service.CurrentSettings())
	}
	if loaded, _ := store.Load(); loaded != custom {
		t.Fatalf("expected persisted settings unchanged, got %#v", loaded)
	}
	if pushed != 0 {
		t.Fatalf("expected no broadcast on error, got %d", pushed)
	}
}
