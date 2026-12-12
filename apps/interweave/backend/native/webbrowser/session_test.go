package webbrowser

import (
	"fmt"
	"testing"
)

func TestSessionOpenAndPinSemantics(t *testing.T) {
	s := NewSession(12)

	// 1. 首次打开：创建首 Tab 并标记可见
	act1 := s.Open("https://a.example.com", "Site A", "res-1")
	if !act1.ResetAll || act1.CreatedTabID == "" || !act1.Snapshot.Visible || act1.Snapshot.Pinned {
		t.Fatalf("unexpected initial open: %+v", act1)
	}
	if len(act1.Snapshot.Tabs) != 1 || act1.Snapshot.SourceResourceID != "res-1" {
		t.Fatalf("unexpected initial snapshot: %+v", act1.Snapshot)
	}

	// 2. 同资源同 URL 再打开：复用现有 Tab
	act2 := s.Open("https://a.example.com", "Site A", "res-1")
	if !act2.ReusedExisting || act2.ResetAll || act2.ActivatedTabID != act1.CreatedTabID {
		t.Fatalf("expected reuse for same resource+URL, got %+v", act2)
	}

	// 3. 未 Pin 时打开另一个资源：清空旧 Tab，替换新资源
	act3 := s.Open("https://b.example.com", "Site B", "res-2")
	if !act3.ResetAll || len(act3.ClosedTabIDs) != 1 || act3.ClosedTabIDs[0] != act1.CreatedTabID {
		t.Fatalf("expected reset on different resource when unpinned, got %+v", act3)
	}
	if act3.Snapshot.SourceResourceID != "res-2" || len(act3.Snapshot.Tabs) != 1 {
		t.Fatalf("unexpected snapshot after switch: %+v", act3.Snapshot)
	}

	// 4. 开启 Pin 后再打开新资源：追加新 Tab 而不清空现场
	s.SetPinned(true)
	act4 := s.Open("https://c.example.com", "Site C", "res-3")
	if act4.ResetAll || act4.ReusedExisting || len(act4.Snapshot.Tabs) != 2 {
		t.Fatalf("expected append tab when pinned, got %+v", act4)
	}
	if act4.Snapshot.ActiveTabID != act4.CreatedTabID {
		t.Fatalf("expected newly appended tab active")
	}

	// 5. Pin 状态下焦点切换不自动关闭
	if s.ShouldCloseForFocusedResource("res-999") {
		t.Fatalf("pinned session must not auto-close on focused resource change")
	}
	if s.ShouldCloseIfUnpinned() {
		t.Fatalf("pinned session must not close on CloseIfUnpinned")
	}

	// 6. 取消 Pin 后，焦点切到其他资源应关闭，同资源不关闭
	s.SetPinned(false)
	if s.ShouldCloseForFocusedResource("res-2") {
		t.Fatalf("same source resource must not trigger auto-close")
	}
	if !s.ShouldCloseForFocusedResource("res-999") {
		t.Fatalf("different focused resource must trigger auto-close when unpinned")
	}
}

func TestSessionMaxTabsAutoEvictsOldestInactive(t *testing.T) {
	s := NewSession(3)
	a1 := s.Open("https://1.example.com", "One", "res-1")
	s.SetPinned(true)
	a2 := s.CreatePopupTab("https://2.example.com", "Two")
	a3 := s.CreatePopupTab("https://3.example.com", "Three")

	// 激活最早的 Tab 1，确保淘汰的是最早的「非活跃」Tab 2，而非正在浏览的 Tab 1
	s.ActivateTab(a1.CreatedTabID)

	a4 := s.CreatePopupTab("https://4.example.com", "Four")
	if a4.EvictedTabID != a2.CreatedTabID {
		t.Fatalf("expected oldest inactive tab %q evicted, got %q", a2.CreatedTabID, a4.EvictedTabID)
	}
	if len(a4.Snapshot.Tabs) != 3 {
		t.Fatalf("expected 3 tabs after eviction, got %d", len(a4.Snapshot.Tabs))
	}
	if a4.Snapshot.Tabs[0].ID != a1.CreatedTabID || a4.Snapshot.Tabs[1].ID != a3.CreatedTabID || a4.Snapshot.Tabs[2].ID != a4.CreatedTabID {
		t.Fatalf("unexpected remaining tabs: %+v", a4.Snapshot.Tabs)
	}
	if a4.Snapshot.Notice == nil || a4.Snapshot.Notice.Kind != NoticeKindTabEvicted {
		t.Fatalf("expected tab_evicted notice, got %+v", a4.Snapshot.Notice)
	}
}

func TestSessionCloseTabAndHide(t *testing.T) {
	s := NewSession(12)
	a1 := s.Open("https://1.example.com", "One", "res-1")
	a2 := s.CreatePopupTab("https://2.example.com", "Two")
	a3 := s.CreatePopupTab("https://3.example.com", "Three")

	// 关闭末尾活跃 Tab 3 -> 自动切回 Tab 2
	c1 := s.CloseTab(a3.CreatedTabID)
	if !c1.Closed || c1.ShouldHideWindow || c1.NewActiveTabID != a2.CreatedTabID {
		t.Fatalf("unexpected close result: %+v", c1)
	}

	// 关闭其他 Tab，仅留 Tab 1
	closedOthers, snap, ok := s.CloseOtherTabs(a1.CreatedTabID)
	if !ok || len(closedOthers) != 1 || closedOthers[0] != a2.CreatedTabID || len(snap.Tabs) != 1 {
		t.Fatalf("unexpected CloseOtherTabs: closed=%v snap=%+v ok=%v", closedOthers, snap, ok)
	}

	// 关闭最后一个 Tab -> 隐藏窗口并清空
	cLast := s.CloseTab(a1.CreatedTabID)
	if !cLast.Closed || !cLast.ShouldHideWindow || cLast.Snapshot.Visible || len(cLast.Snapshot.Tabs) != 0 {
		t.Fatalf("expected window hide when last tab closed, got %+v", cLast)
	}
}

func TestSessionSwitchRelativeAndUpdates(t *testing.T) {
	s := NewSession(12)
	t1 := s.Open("https://1.example.com", "One", "res-1").CreatedTabID
	t2 := s.CreatePopupTab("https://2.example.com", "Two").CreatedTabID
	t3 := s.CreatePopupTab("https://3.example.com", "Three").CreatedTabID

	// 当前在 t3，+1 循环到 t1
	nextID, _, ok := s.SwitchRelativeTab(1)
	if !ok || nextID != t1 {
		t.Fatalf("SwitchRelativeTab(+1) = (%q, %v), want %q", nextID, ok, t1)
	}
	// -1 循环回 t3
	prevID, _, ok := s.SwitchRelativeTab(-1)
	if !ok || prevID != t3 {
		t.Fatalf("SwitchRelativeTab(-1) = (%q, %v), want %q", prevID, ok, t3)
	}

	// 更新导航、标题、进度与错误
	s.UpdateTabNavigation(t2, "https://2.example.com/sub", true, true, false)
	s.UpdateTabTitle(t2, "Sub Page")
	s.UpdateTabProgress(t2, 0.5, true)
	snap, ok := s.SetTabError(t2, TabError{Code: -1009, Message: "offline", FailedURL: "https://2.example.com/sub", Recoverable: true})
	if !ok {
		t.Fatalf("expected SetTabError ok")
	}
	tab, found := s.TabByID(t2)
	if !found || tab.Status != TabStatusError || tab.Error == nil || tab.Error.Code != -1009 {
		t.Fatalf("unexpected error tab state: %+v", tab)
	}
	if snap.Tabs[1].Title != "Sub Page" || !snap.Tabs[1].CanGoBack {
		t.Fatalf("unexpected updated tab metadata: %+v", snap.Tabs[1])
	}

	s.ClearTabError(t2)
	s.UpdateTabProgress(t2, 1.0, false)
	tab, _ = s.TabByID(t2)
	if tab.Status != TabStatusReady || tab.Error != nil || tab.Progress != 1.0 {
		t.Fatalf("expected ready tab after ClearTabError+progress, got %+v", tab)
	}

	// 批量验证 MaxTabs=12 默认容量
	s12 := NewSession(0)
	s12.Open("https://0.example.com", "0", "r0")
	for i := 1; i < DefaultMaxTabs; i++ {
		s12.CreatePopupTab(fmt.Sprintf("https://%d.example.com", i), fmt.Sprintf("%d", i))
	}
	if len(s12.Snapshot().Tabs) != DefaultMaxTabs {
		t.Fatalf("expected %d tabs", DefaultMaxTabs)
	}
}
