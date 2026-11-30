package main

import (
	"bytes"
	"encoding/binary"
	"image/png"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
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
