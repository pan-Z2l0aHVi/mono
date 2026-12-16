package menu

// cspell:ignore nolint

import (
	"context"
	"reflect"
	"sync"
	"testing"
)

type stubMenuController struct {
	mu       sync.Mutex
	snapshot []MenuItem
	invoked  []string
	reported [][]Command
}

func (c *stubMenuController) MenuSnapshot() []MenuItem {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.snapshot
}

func (c *stubMenuController) InvokeMenuItem(command Command, role string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.invoked = append(c.invoked, string(command)+"|"+role)
}

func (c *stubMenuController) ReportDisabledCommands(disabled []Command) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.reported = append(c.reported, append([]Command(nil), disabled...))
}

func TestGetMenuReturnsNonNilEmptySliceWhenUnboundCancelledOrNilSnapshot(t *testing.T) {
	service := NewService()

	if got := service.GetMenu(context.Background()); got == nil || len(got) != 0 {
		t.Fatalf("expected non-nil empty slice when unbound, got %#v", got)
	}
	if got := service.GetMenu(nil); got == nil || len(got) != 0 { //nolint:staticcheck // intentionally testing defensive nil context handling
		t.Fatalf("expected non-nil empty slice with nil ctx when unbound, got %#v", got)
	}

	ctrl := &stubMenuController{snapshot: nil}
	service.Bind(ctrl)
	if got := service.GetMenu(context.Background()); got == nil || len(got) != 0 {
		t.Fatalf("expected non-nil empty slice when controller returns nil, got %#v", got)
	}

	ctrl.snapshot = []MenuItem{{Label: "文件", Children: []MenuItem{{Label: "导入资源", Command: CommandAddResource}}}}
	got := service.GetMenu(context.Background())
	if len(got) != 1 || got[0].Label != "文件" || len(got[0].Children) != 1 {
		t.Fatalf("unexpected menu snapshot: %#v", got)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if cancelled := service.GetMenu(ctx); cancelled == nil || len(cancelled) != 0 {
		t.Fatalf("expected non-nil empty slice for cancelled ctx, got %#v", cancelled)
	}
}

func TestInvokeMenuItemValidatesCommandBlocksFallthroughAndHonoursContext(t *testing.T) {
	service := NewService()
	// 未绑定时安全 no-op。
	service.InvokeMenuItem(context.Background(), CommandOpenSettings, "")
	service.InvokeMenuItem(nil, "", RoleAbout) //nolint:staticcheck // intentionally testing defensive nil context handling

	ctrl := &stubMenuController{}
	service.Bind(ctrl)

	// 未知 command 即使附带合法 role 也必须直接拦截，绝不穿透到 role 分支。
	service.InvokeMenuItem(context.Background(), Command("unknown-command"), RoleQuit)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	service.InvokeMenuItem(ctx, CommandOpenSettings, "")
	service.InvokeMenuItem(ctx, "", RoleQuit)

	service.InvokeMenuItem(context.Background(), CommandOpenSettings, "")
	service.InvokeMenuItem(context.Background(), "", RoleAbout)

	want := []string{"open-settings|", "|about"}
	if !reflect.DeepEqual(ctrl.invoked, want) {
		t.Fatalf("expected %v, got %v", want, ctrl.invoked)
	}
}

func TestReportDisabledCommandsFiltersUnknownWithoutMutatingInputAndHonoursContext(t *testing.T) {
	service := NewService()
	// 未绑定时安全 no-op。
	service.ReportDisabledCommands(context.Background(), []Command{CommandFocusSearch})

	ctrl := &stubMenuController{}
	service.Bind(ctrl)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	service.ReportDisabledCommands(ctx, []Command{CommandFocusSearch})
	if len(ctrl.reported) != 0 {
		t.Fatalf("expected cancelled report to be ignored, got %v", ctrl.reported)
	}

	input := []Command{"not-a-command", CommandToggleFilterBar, "also-unknown", CommandNavigateBack}
	inputSnapshot := append([]Command(nil), input...)
	service.ReportDisabledCommands(context.Background(), input)

	if !reflect.DeepEqual(input, inputSnapshot) {
		t.Fatalf("expected caller slice to remain untouched: got %v, want %v", input, inputSnapshot)
	}
	want := [][]Command{{CommandToggleFilterBar, CommandNavigateBack}}
	if !reflect.DeepEqual(ctrl.reported, want) {
		t.Fatalf("expected filtered commands %v, got %v", want, ctrl.reported)
	}
}

func TestServiceConcurrentBindAndRPC(t *testing.T) {
	service := NewService()
	ctrlA := &stubMenuController{snapshot: []MenuItem{{Label: "A"}}}
	ctrlB := &stubMenuController{snapshot: []MenuItem{{Label: "B"}}}

	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			for j := 0; j < 50; j++ {
				switch (idx + j) % 4 {
				case 0:
					service.Bind(ctrlA)
				case 1:
					service.Bind(ctrlB)
				case 2:
					_ = service.GetMenu(context.Background())
				case 3:
					service.ReportDisabledCommands(context.Background(), []Command{CommandFocusSearch})
					service.InvokeMenuItem(context.Background(), CommandOpenSettings, "")
				}
			}
		}(i)
	}
	wg.Wait()
}
