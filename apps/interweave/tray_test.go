package main

import (
	"bytes"
	"encoding/binary"
	"image/png"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/internal/shell"
)

func TestTrayIconsEmbedded(t *testing.T) {
	for name, icon := range map[string][]byte{
		"macOS template": trayTemplateIcon,
		"Linux PNG":      trayIconForLinux,
		"Windows ICO":    trayIconForWindows,
	} {
		if len(icon) == 0 {
			t.Fatalf("expected embedded %s tray icon bytes to be non-empty", name)
		}
	}

	// 校验 Windows ICO 包含高 DPI 托盘与桌面全档位，且四角透明（macOS 风格圆角）。
	if len(trayIconForWindows) < 6 {
		t.Fatal("invalid Windows ICO header")
	}
	count := int(binary.LittleEndian.Uint16(trayIconForWindows[4:6]))
	seen := make(map[int]bool, count)
	for i := 0; i < count; i++ {
		off := 6 + i*16
		w := int(trayIconForWindows[off])
		if w == 0 {
			w = 256
		}
		sz := int(binary.LittleEndian.Uint32(trayIconForWindows[off+8 : off+12]))
		imgOff := int(binary.LittleEndian.Uint32(trayIconForWindows[off+12 : off+16]))
		img, err := png.Decode(bytes.NewReader(trayIconForWindows[imgOff : imgOff+sz]))
		if err != nil {
			t.Fatalf("expected PNG frame at %dx%d: %v", w, w, err)
		}
		_, _, _, a := img.At(0, 0).RGBA()
		if a != 0 {
			t.Fatalf("expected transparent rounded corner at %dx%d, got alpha=%d", w, w, a)
		}
		seen[w] = true
	}
	for _, want := range []int{16, 20, 24, 32, 40, 48, 64, 128, 256} {
		if !seen[want] {
			t.Fatalf("Windows ICO missing expected %dx%d frame", want, want)
		}
	}
}

func TestTrayIconsForPlatform(t *testing.T) {
	macIcon, macTemplate := trayIconsFor("darwin")
	if len(macTemplate) == 0 || len(macIcon) != 0 {
		t.Fatal("macOS should use a template icon only")
	}
	if !bytes.Equal(macTemplate, trayTemplateIcon) {
		t.Fatal("macOS template icon must come from the supplied asset")
	}

	winIcon, winTemplate := trayIconsFor("windows")
	if len(winTemplate) != 0 || !bytes.Equal(winIcon, trayIconForWindows) {
		t.Fatal("Windows should reuse the rounded colored app icon ICO")
	}

	linuxIcon, linuxTemplate := trayIconsFor("linux")
	if len(linuxTemplate) != 0 || !bytes.Equal(linuxIcon, trayIconForLinux) {
		t.Fatal("Linux should use a PNG icon only; Wails cannot decode ICO for the Linux tray")
	}
}

func TestTrayLightModeCheckbox(t *testing.T) {
	items := buildTrayMenu(i18n.ZhCN, false, false, nil, nil, nil, nil)
	if items.lightModeItem == nil || !items.lightModeItem.IsCheckbox() {
		t.Fatal("light mode must be a checkbox menu item")
	}
	if got := items.lightModeItem.Label(); got != i18n.T(i18n.ZhCN, i18n.KeyTrayLightMode) {
		t.Fatalf("expected fixed label %q, got %q", i18n.T(i18n.ZhCN, i18n.KeyTrayLightMode), got)
	}
	if items.lightModeItem.Checked() {
		t.Fatal("light mode must start unchecked in normal mode")
	}

	items.lightModeItem.SetChecked(true)
	items.menu.Update()
	if !items.lightModeItem.Checked() {
		t.Fatal("expected light mode checkbox to reflect the authoritative state")
	}

	checkedItems := buildTrayMenu(i18n.ZhCN, true, false, nil, nil, nil, nil)
	if !checkedItems.lightModeItem.Checked() {
		t.Fatal("light mode must start checked when already in light mode")
	}
}

func TestTrayMCPCheckbox(t *testing.T) {
	items := buildTrayMenu(i18n.ZhCN, false, false, nil, nil, nil, nil)
	if items.mcpItem == nil || !items.mcpItem.IsCheckbox() {
		t.Fatal("enable MCP server must be a checkbox menu item")
	}
	if got := items.mcpItem.Label(); got != i18n.T(i18n.ZhCN, i18n.KeyTrayEnableMCP) {
		t.Fatalf("expected label %q, got %q", i18n.T(i18n.ZhCN, i18n.KeyTrayEnableMCP), got)
	}
	if items.mcpItem.Checked() {
		t.Fatal("enable MCP server must start unchecked when disabled")
	}

	items.mcpItem.SetChecked(true)
	items.menu.Update()
	if !items.mcpItem.Checked() {
		t.Fatal("expected enable MCP server checkbox to reflect authoritative state")
	}

	checkedItems := buildTrayMenu(i18n.En, false, true, nil, nil, nil, nil)
	if got := checkedItems.mcpItem.Label(); got != i18n.T(i18n.En, i18n.KeyTrayEnableMCP) {
		t.Fatalf("expected English label %q, got %q", i18n.T(i18n.En, i18n.KeyTrayEnableMCP), got)
	}
	if !checkedItems.mcpItem.Checked() {
		t.Fatal("enable MCP server must start checked when enabled")
	}
}

func TestWindowSlotGenerationTrackingAndDetach(t *testing.T) {
	slot := &windowSlot{currentID: 2}
	if slot.isCurrent(0) || slot.isCurrent(1) || !slot.isCurrent(2) {
		t.Fatalf("expected only windowID=2 to match current slot")
	}
	// 零值或不匹配 ID 的 Detach/Destroy 必须幂等空转。
	slot.Detach(0)
	slot.Detach(1)
	slot.Destroy(0)
	slot.Destroy(1)
	if !slot.isCurrent(2) {
		t.Fatal("mismatched or zero Detach/Destroy must not clear current window")
	}
	slot.Detach(2)
	if slot.isCurrent(2) {
		t.Fatal("expected matching Detach to clear current window ID")
	}
}

type stubTrayInstance struct {
	setMenuCalls int
	destroyed    int
	lastMenu     *application.Menu
}

func (s *stubTrayInstance) SetMenu(menu *application.Menu) {
	s.setMenuCalls++
	s.lastMenu = menu
}

func (s *stubTrayInstance) Destroy() {
	s.destroyed++
}

func TestWailsTrayAdapterLifecycleAndSync(t *testing.T) {
	var created []*stubTrayInstance
	adapter := &wailsTrayAdapter{
		createTray: func(_ func()) trayInstance {
			inst := &stubTrayInstance{}
			created = append(created, inst)
			return inst
		},
	}

	// 1. 初始未启用：不创建托盘。
	adapter.Sync(shell.TrayState{Enabled: false, Locale: string(i18n.ZhCN)}, shell.TrayActions{})
	if len(created) != 0 {
		t.Fatalf("expected no tray created when disabled, got %d", len(created))
	}

	// 2. 启用后仅创建一次并安装初始菜单。
	adapter.Sync(shell.TrayState{Enabled: true, LightMode: false, MCPEnabled: false, Locale: string(i18n.ZhCN)}, shell.TrayActions{})
	if len(created) != 1 || created[0].setMenuCalls != 1 {
		t.Fatalf("expected 1 tray created & 1 SetMenu call, got created=%d setMenu=%d", len(created), created[0].setMenuCalls)
	}
	if adapter.lightModeItem.Checked() || adapter.mcpItem.Checked() {
		t.Fatal("expected checkboxes to start unchecked")
	}

	// 3. 重复启用且 Locale 未变：不重建托盘也不重装菜单，仅原地更新勾选态（且不做二次去重以纠偏 OS 翻转）。
	adapter.Sync(shell.TrayState{Enabled: true, LightMode: true, MCPEnabled: true, Locale: string(i18n.ZhCN)}, shell.TrayActions{})
	if len(created) != 1 || created[0].setMenuCalls != 1 {
		t.Fatalf("expected in-place checkbox update without recreating tray/menu, got created=%d setMenu=%d", len(created), created[0].setMenuCalls)
	}
	if !adapter.lightModeItem.Checked() || !adapter.mcpItem.Checked() {
		t.Fatal("expected checkboxes updated to true in-place")
	}

	// 模拟 OS 自动翻转后强制同态 Sync：必须纠回真实勾选态。
	adapter.mcpItem.SetChecked(false)
	adapter.Sync(shell.TrayState{Enabled: true, LightMode: true, MCPEnabled: true, Locale: string(i18n.ZhCN)}, shell.TrayActions{})
	if !adapter.mcpItem.Checked() {
		t.Fatal("expected same-state Sync to snap OS-flipped checkbox back to authoritative state")
	}

	// 4. Locale 变更：不重建托盘，但重装新语言菜单。
	adapter.Sync(shell.TrayState{Enabled: true, LightMode: true, MCPEnabled: true, Locale: string(i18n.En)}, shell.TrayActions{})
	if len(created) != 1 || created[0].setMenuCalls != 2 {
		t.Fatalf("expected menu rebuilt on locale change without recreating tray, got created=%d setMenu=%d", len(created), created[0].setMenuCalls)
	}
	if got := adapter.mcpItem.Label(); got != i18n.T(i18n.En, i18n.KeyTrayEnableMCP) {
		t.Fatalf("expected English menu label %q, got %q", i18n.T(i18n.En, i18n.KeyTrayEnableMCP), got)
	}

	// 5. 禁用后销毁一次并清空所有内部句柄；重复禁用不重复销毁。
	adapter.Sync(shell.TrayState{Enabled: false, Locale: string(i18n.En)}, shell.TrayActions{})
	adapter.Sync(shell.TrayState{Enabled: false, Locale: string(i18n.En)}, shell.TrayActions{})
	if created[0].destroyed != 1 {
		t.Fatalf("expected tray destroyed exactly once, got %d", created[0].destroyed)
	}
	if adapter.tray != nil || adapter.menu != nil || adapter.lightModeItem != nil || adapter.mcpItem != nil || adapter.locale != "" {
		t.Fatal("expected adapter handles and locale cleared on destroy")
	}

	// 6. 再次启用可重新创建新托盘。
	adapter.Sync(shell.TrayState{Enabled: true, LightMode: false, MCPEnabled: false, Locale: string(i18n.ZhCN)}, shell.TrayActions{})
	if len(created) != 2 || created[1].setMenuCalls != 1 {
		t.Fatalf("expected 2nd tray created on re-enable, got created=%d setMenu=%d", len(created), created[1].setMenuCalls)
	}
}
