package webbrowser

import (
	"fmt"
	"math"
	"strings"
	"sync"
)

// OpenAction 描述 Session.Open 之后需要由编排层对原生 Host 执行的动作计划。
type OpenAction struct {
	ResetAll       bool
	ClosedTabIDs   []string
	EvictedTabID   string
	CreatedTabID   string
	ActivatedTabID string
	ReusedExisting bool
	InitialURL     string
	Snapshot       BrowserSnapshot
}

// PopupTabAction 描述 target="_blank" 等新窗口请求在状态机中的结果。
type PopupTabAction struct {
	EvictedTabID   string
	CreatedTabID   string
	ActivatedTabID string
	Snapshot       BrowserSnapshot
}

// CloseTabAction 描述关闭单个标签页后的状态迁移结果。
type CloseTabAction struct {
	Closed           bool
	ShouldHideWindow bool
	NewActiveTabID   string
	Snapshot         BrowserSnapshot
}

// Session 是迷你浏览器的纯 Go 多标签页与状态唯一真相源。
type Session struct {
	mu               sync.Mutex
	maxTabs          int
	nextSeq          uint64
	visible          bool
	pinned           bool
	sourceResourceID string
	activeTabID      string
	tabs             []TabState
	notice           *Notice
}

// NewSession 创建迷你浏览器状态机；maxTabs <= 0 时使用 DefaultMaxTabs (12)。
func NewSession(maxTabs int) *Session {
	if maxTabs <= 0 {
		maxTabs = DefaultMaxTabs
	}
	return &Session{
		maxTabs: maxTabs,
		tabs:    make([]TabState, 0, maxTabs),
	}
}

// Snapshot 返回当前状态的深拷贝快照（Tabs 始终为非 nil 切片）。
func (s *Session) Snapshot() BrowserSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.snapshotLocked()
}

// Open 按 v3 语义打开或聚焦一个外部网页资源：
// - 窗口未显示：清空旧态、建首 Tab、重置 Pin；
// - 已显示且未 Pin：同资源且同 URL 命中则复用切 Tab，否则清空旧 Tab 加载新资源；
// - 已显示且已 Pin：同 URL 命中则切 Tab，否则追加新 Tab（满上限自动淘汰最早非活跃 Tab）。
func (s *Session) Open(targetURL, title, resourceID string) OpenAction {
	s.mu.Lock()
	defer s.mu.Unlock()

	normalizedURL := strings.TrimSpace(targetURL)
	resolvedTitle := resolveTabTitle(title, normalizedURL)
	host := ExtractDisplayHost(normalizedURL)
	isSecure := strings.HasPrefix(strings.ToLower(normalizedURL), "https://")
	trimmedResourceID := strings.TrimSpace(resourceID)

	s.notice = nil

	if !s.visible {
		closed := s.collectTabIDsLocked()
		s.tabs = s.tabs[:0]
		s.visible = true
		s.pinned = false
		s.sourceResourceID = trimmedResourceID

		tab := s.newTabLocked(normalizedURL, host, resolvedTitle, isSecure)
		s.tabs = append(s.tabs, tab)
		s.activeTabID = tab.ID

		return OpenAction{
			ResetAll:       true,
			ClosedTabIDs:   closed,
			CreatedTabID:   tab.ID,
			ActivatedTabID: tab.ID,
			InitialURL:     normalizedURL,
			Snapshot:       s.snapshotLocked(),
		}
	}

	if !s.pinned {
		if trimmedResourceID != "" && trimmedResourceID == s.sourceResourceID {
			if idx := s.findTabByURLLocked(normalizedURL); idx >= 0 {
				s.activeTabID = s.tabs[idx].ID
				return OpenAction{
					ActivatedTabID: s.activeTabID,
					ReusedExisting: true,
					InitialURL:     normalizedURL,
					Snapshot:       s.snapshotLocked(),
				}
			}
		}

		closed := s.collectTabIDsLocked()
		s.tabs = s.tabs[:0]
		s.sourceResourceID = trimmedResourceID

		tab := s.newTabLocked(normalizedURL, host, resolvedTitle, isSecure)
		s.tabs = append(s.tabs, tab)
		s.activeTabID = tab.ID

		return OpenAction{
			ResetAll:       true,
			ClosedTabIDs:   closed,
			CreatedTabID:   tab.ID,
			ActivatedTabID: tab.ID,
			InitialURL:     normalizedURL,
			Snapshot:       s.snapshotLocked(),
		}
	}

	// 已显示且已 Pin：保留用户现场，优先复用已有 URL，否则追加（满上限淘汰最早非活跃 Tab）。
	if idx := s.findTabByURLLocked(normalizedURL); idx >= 0 {
		s.activeTabID = s.tabs[idx].ID
		return OpenAction{
			ActivatedTabID: s.activeTabID,
			ReusedExisting: true,
			InitialURL:     normalizedURL,
			Snapshot:       s.snapshotLocked(),
		}
	}

	evictedID := s.evictOldestInactiveIfFullLocked()
	tab := s.newTabLocked(normalizedURL, host, resolvedTitle, isSecure)
	s.tabs = append(s.tabs, tab)
	s.activeTabID = tab.ID
	if evictedID != "" {
		s.notice = NewNotice(NoticeKindTabEvicted, "", "")
	}

	return OpenAction{
		EvictedTabID:   evictedID,
		CreatedTabID:   tab.ID,
		ActivatedTabID: tab.ID,
		InitialURL:     normalizedURL,
		Snapshot:       s.snapshotLocked(),
	}
}

// CreatePopupTab 处理网页内 target="_blank" 或 window.open 产生的新标签页。
func (s *Session) CreatePopupTab(targetURL, title string) PopupTabAction {
	s.mu.Lock()
	defer s.mu.Unlock()

	normalizedURL := strings.TrimSpace(targetURL)
	resolvedTitle := resolveTabTitle(title, normalizedURL)
	host := ExtractDisplayHost(normalizedURL)
	isSecure := strings.HasPrefix(strings.ToLower(normalizedURL), "https://")

	evictedID := s.evictOldestInactiveIfFullLocked()
	tab := s.newTabLocked(normalizedURL, host, resolvedTitle, isSecure)
	s.tabs = append(s.tabs, tab)
	s.activeTabID = tab.ID
	s.visible = true
	if evictedID != "" {
		s.notice = NewNotice(NoticeKindTabEvicted, "", "")
	}

	return PopupTabAction{
		EvictedTabID:   evictedID,
		CreatedTabID:   tab.ID,
		ActivatedTabID: tab.ID,
		Snapshot:       s.snapshotLocked(),
	}
}

// ActivateTab 切换当前激活标签页。
func (s *Session) ActivateTab(tabID string) (BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if idx := s.findTabByIDLocked(tabID); idx < 0 {
		return s.snapshotLocked(), false
	}
	s.activeTabID = tabID
	return s.snapshotLocked(), true
}

// SwitchRelativeTab 按偏移量循环切换标签页（delta > 0 切下一个，delta < 0 切上一个）。
func (s *Session) SwitchRelativeTab(delta int) (string, BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	n := len(s.tabs)
	if n <= 1 || delta == 0 {
		return s.activeTabID, s.snapshotLocked(), false
	}
	curIdx := s.findTabByIDLocked(s.activeTabID)
	if curIdx < 0 {
		curIdx = 0
	}
	nextIdx := ((curIdx+delta)%n + n) % n
	s.activeTabID = s.tabs[nextIdx].ID
	return s.activeTabID, s.snapshotLocked(), true
}

// CloseTab 关闭指定标签页；若关闭的是最后一个标签页，则重置会话并指示隐藏窗口。
func (s *Session) CloseTab(tabID string) CloseTabAction {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return CloseTabAction{Snapshot: s.snapshotLocked()}
	}

	wasActive := s.tabs[idx].ID == s.activeTabID
	s.tabs = append(s.tabs[:idx], s.tabs[idx+1:]...)

	if len(s.tabs) == 0 {
		s.visible = false
		s.pinned = false
		s.sourceResourceID = ""
		s.activeTabID = ""
		s.notice = nil
		return CloseTabAction{
			Closed:           true,
			ShouldHideWindow: true,
			Snapshot:         s.snapshotLocked(),
		}
	}

	if wasActive {
		nextIdx := idx
		if nextIdx >= len(s.tabs) {
			nextIdx = len(s.tabs) - 1
		}
		s.activeTabID = s.tabs[nextIdx].ID
	}

	return CloseTabAction{
		Closed:         true,
		NewActiveTabID: s.activeTabID,
		Snapshot:       s.snapshotLocked(),
	}
}

// CloseOtherTabs 关闭除 keepTabID 之外的所有标签页，并激活 keepTabID。
func (s *Session) CloseOtherTabs(keepTabID string) ([]string, BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	keepIdx := s.findTabByIDLocked(keepTabID)
	if keepIdx < 0 {
		return nil, s.snapshotLocked(), false
	}

	closed := make([]string, 0, len(s.tabs)-1)
	kept := s.tabs[keepIdx]
	for i, tab := range s.tabs {
		if i != keepIdx {
			closed = append(closed, tab.ID)
		}
	}
	s.tabs = s.tabs[:0]
	s.tabs = append(s.tabs, kept)
	s.activeTabID = kept.ID
	return closed, s.snapshotLocked(), true
}

// HideAndClear 隐藏窗口并清空全部标签页与 Pin 状态（窗口壳仍可常驻保活）。
func (s *Session) HideAndClear() ([]string, BrowserSnapshot) {
	s.mu.Lock()
	defer s.mu.Unlock()

	closed := s.collectTabIDsLocked()
	s.tabs = s.tabs[:0]
	s.visible = false
	s.pinned = false
	s.sourceResourceID = ""
	s.activeTabID = ""
	s.notice = nil
	return closed, s.snapshotLocked()
}

// SetPinned 切换 Pin 状态（Pin 仅豁免自动关闭，不强制置顶）。
func (s *Session) SetPinned(pinned bool) BrowserSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pinned = pinned
	return s.snapshotLocked()
}

// ShouldCloseForFocusedResource 判断主窗口焦点切换到 resourceID 时是否应自动关闭预览窗。
func (s *Session) ShouldCloseForFocusedResource(resourceID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	trimmed := strings.TrimSpace(resourceID)
	if !s.visible || s.pinned || trimmed == "" {
		return false
	}
	return trimmed != s.sourceResourceID
}

// ShouldCloseIfUnpinned 判断主窗口开抽屉/多选/切路由时是否应自动关闭预览窗。
func (s *Session) ShouldCloseIfUnpinned() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.visible && !s.pinned
}

// ActiveTab 返回当前激活标签页的副本。
func (s *Session) ActiveTab() (TabState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(s.activeTabID)
	if idx < 0 {
		return TabState{}, false
	}
	return cloneTab(s.tabs[idx]), true
}

// TabByID 返回指定标签页的副本。
func (s *Session) TabByID(tabID string) (TabState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return TabState{}, false
	}
	return cloneTab(s.tabs[idx]), true
}

// UpdateTabNavigation 更新标签页 URL、安全态与前进/后退可用状态。
func (s *Session) UpdateTabNavigation(tabID, targetURL string, isSecure, canGoBack, canGoForward bool) (BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return s.snapshotLocked(), false
	}
	tab := &s.tabs[idx]
	if trimmed := strings.TrimSpace(targetURL); trimmed != "" {
		tab.URL = trimmed
		if host := ExtractDisplayHost(trimmed); host != "" {
			tab.DisplayHost = host
			if tab.Title == "" {
				tab.Title = host
			}
		}
	}
	tab.IsSecure = isSecure
	tab.CanGoBack = canGoBack
	tab.CanGoForward = canGoForward
	return s.snapshotLocked(), true
}

// UpdateTabTitle 更新标签页标题。
func (s *Session) UpdateTabTitle(tabID, title string) (BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return s.snapshotLocked(), false
	}
	if trimmed := strings.TrimSpace(title); trimmed != "" {
		s.tabs[idx].Title = trimmed
	}
	return s.snapshotLocked(), true
}

// UpdateTabProgress 更新标签页加载进度与加载态。
func (s *Session) UpdateTabProgress(tabID string, progress float64, loading bool) (BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return s.snapshotLocked(), false
	}
	tab := &s.tabs[idx]
	tab.Progress = clampProgress(progress)
	if loading {
		tab.Status = TabStatusLoading
		tab.Error = nil
	} else if tab.Status != TabStatusError {
		tab.Status = TabStatusReady
		if tab.Progress < 1 {
			tab.Progress = 1
		}
	}
	return s.snapshotLocked(), true
}

// SetTabError 标记标签页进入可恢复错误状态。
func (s *Session) SetTabError(tabID string, tabErr TabError) (BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return s.snapshotLocked(), false
	}
	tab := &s.tabs[idx]
	errCopy := tabErr
	tab.Status = TabStatusError
	tab.Progress = 0
	tab.Error = &errCopy
	return s.snapshotLocked(), true
}

// ClearTabError 清除标签页错误状态并切回加载中。
func (s *Session) ClearTabError(tabID string) (BrowserSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	idx := s.findTabByIDLocked(tabID)
	if idx < 0 {
		return s.snapshotLocked(), false
	}
	tab := &s.tabs[idx]
	tab.Status = TabStatusLoading
	tab.Progress = 0.05
	tab.Error = nil
	return s.snapshotLocked(), true
}

// SetNotice 设置顶栏轻量提示（如文件下载已拦截）。
func (s *Session) SetNotice(notice *Notice) BrowserSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()

	if notice == nil {
		s.notice = nil
	} else {
		n := *notice
		s.notice = &n
	}
	return s.snapshotLocked()
}

// ClearNotice 清除当前提示。
func (s *Session) ClearNotice() BrowserSnapshot {
	return s.SetNotice(nil)
}

func (s *Session) newTabLocked(targetURL, host, title string, isSecure bool) TabState {
	s.nextSeq++
	return TabState{
		ID:          fmt.Sprintf("tab-%d", s.nextSeq),
		URL:         targetURL,
		DisplayHost: host,
		Title:       title,
		Status:      TabStatusLoading,
		Progress:    0.05,
		IsSecure:    isSecure,
	}
}

func (s *Session) evictOldestInactiveIfFullLocked() string {
	if len(s.tabs) < s.maxTabs {
		return ""
	}
	evictIdx := -1
	for i, tab := range s.tabs {
		if tab.ID != s.activeTabID {
			evictIdx = i
			break
		}
	}
	if evictIdx < 0 {
		evictIdx = 0
	}
	evictedID := s.tabs[evictIdx].ID
	s.tabs = append(s.tabs[:evictIdx], s.tabs[evictIdx+1:]...)
	return evictedID
}

func (s *Session) findTabByIDLocked(tabID string) int {
	for i := range s.tabs {
		if s.tabs[i].ID == tabID {
			return i
		}
	}
	return -1
}

func (s *Session) findTabByURLLocked(targetURL string) int {
	for i := range s.tabs {
		if s.tabs[i].URL == targetURL {
			return i
		}
	}
	return -1
}

func (s *Session) collectTabIDsLocked() []string {
	if len(s.tabs) == 0 {
		return nil
	}
	ids := make([]string, len(s.tabs))
	for i, tab := range s.tabs {
		ids[i] = tab.ID
	}
	return ids
}

func (s *Session) snapshotLocked() BrowserSnapshot {
	tabsCopy := make([]TabState, len(s.tabs))
	for i, tab := range s.tabs {
		tabsCopy[i] = cloneTab(tab)
	}
	var noticeCopy *Notice
	if s.notice != nil {
		n := *s.notice
		noticeCopy = &n
	}
	return BrowserSnapshot{
		Visible:          s.visible,
		Pinned:           s.pinned,
		SourceResourceID: s.sourceResourceID,
		ActiveTabID:      s.activeTabID,
		Tabs:             tabsCopy,
		MaxTabs:          s.maxTabs,
		Notice:           noticeCopy,
	}
}

func cloneTab(tab TabState) TabState {
	out := tab
	if tab.Error != nil {
		e := *tab.Error
		out.Error = &e
	}
	return out
}

func resolveTabTitle(title, targetURL string) string {
	if trimmed := strings.TrimSpace(title); trimmed != "" {
		return trimmed
	}
	if host := ExtractDisplayHost(targetURL); host != "" {
		return host
	}
	return targetURL
}

func clampProgress(p float64) float64 {
	if math.IsNaN(p) || p < 0 {
		return 0
	}
	if p > 1 {
		return 1
	}
	return p
}
