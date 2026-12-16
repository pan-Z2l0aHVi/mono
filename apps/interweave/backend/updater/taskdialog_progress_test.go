package updater

import "testing"

func TestTaskDialogProgressState_AvoidsResettingRangeAndMarqueeOnIncrementalUpdates(t *testing.T) {
	var state taskDialogProgressState

	// 1. 首次进入确定进度下载页：初始化关闭 marquee、设置 0..100 范围、设置 0%。
	ops := state.plan(UISnapshot{State: StateDownloading, Indeterminate: false, ProgressPercent: 0})
	if !ops.setMarqueeMode || ops.marqueeMode || !ops.setRange || !ops.setPos || ops.pos != 0 {
		t.Fatalf("initial determinate ops mismatch: %+v", ops)
	}

	// 2. 同页进度前进到 25%：只应发送 TDM_SET_PROGRESS_BAR_POS，绝不再发 marquee/range。
	ops = state.plan(UISnapshot{State: StateDownloading, Indeterminate: false, ProgressPercent: 25})
	if ops.setMarqueeMode || ops.startMarquee || ops.setRange || !ops.setPos || ops.pos != 25 {
		t.Fatalf("incremental progress ops should only set pos: %+v", ops)
	}

	// 3. 仅文案变化但百分比不变：不应发送任何进度条消息。
	ops = state.plan(UISnapshot{State: StateDownloading, Indeterminate: false, ProgressPercent: 25, Message: "updated text"})
	if ops != (taskDialogProgressOps{}) {
		t.Fatalf("unchanged percent should emit no ops, got: %+v", ops)
	}

	// 4. 进度继续前进到 100%（超界值应被 clamp 到 100）。
	ops = state.plan(UISnapshot{State: StateDownloading, Indeterminate: false, ProgressPercent: 120})
	if ops.setMarqueeMode || ops.setRange || !ops.setPos || ops.pos != 100 {
		t.Fatalf("clamped final progress ops mismatch: %+v", ops)
	}
}

func TestTaskDialogProgressState_HandlesModeSwitchAndPageNavigation(t *testing.T) {
	var state taskDialogProgressState

	// 1. 不确定模式初始化一次 marquee。
	ops := state.plan(UISnapshot{State: StateDownloading, Indeterminate: true})
	if !ops.setMarqueeMode || !ops.marqueeMode || !ops.startMarquee || ops.setRange || ops.setPos {
		t.Fatalf("initial indeterminate ops mismatch: %+v", ops)
	}

	// 2. 不确定模式下文案刷新不应重复重置跑马灯。
	ops = state.plan(UISnapshot{State: StateDownloading, Indeterminate: true, Message: "1.2 MB"})
	if ops != (taskDialogProgressOps{}) {
		t.Fatalf("repeated indeterminate update should emit no ops, got: %+v", ops)
	}

	// 3. 同页从不确定切换到确定模式：关闭 marquee、设范围并设位置。
	ops = state.plan(UISnapshot{State: StateDownloading, Indeterminate: false, ProgressPercent: 12})
	if !ops.setMarqueeMode || ops.marqueeMode || !ops.setRange || !ops.setPos || ops.pos != 12 {
		t.Fatalf("indeterminate->determinate switch ops mismatch: %+v", ops)
	}

	// 4. 导航换页后 reset()，新页面重新初始化。
	state.reset()
	ops = state.plan(UISnapshot{State: StateInstalling, Indeterminate: true})
	if !ops.setMarqueeMode || !ops.marqueeMode || !ops.startMarquee {
		t.Fatalf("post-reset ops mismatch: %+v", ops)
	}

	// 5. 进入无进度条页面自动清空状态。
	ops = state.plan(UISnapshot{State: StateReadyToInstall})
	if ops != (taskDialogProgressOps{}) {
		t.Fatalf("non-progress state should emit no ops, got: %+v", ops)
	}
}
