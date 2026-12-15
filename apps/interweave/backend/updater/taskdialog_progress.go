package updater

// taskDialogProgressState 追踪 Windows TaskDialog 当前页已下发到进度条控件的状态，
// 避免在同页刷新进度时重复发送 TDM_SET_MARQUEE_PROGRESS_BAR / TDM_SET_PROGRESS_BAR_RANGE
// 导致 Windows 进度条频繁重置回 0%。
type taskDialogProgressState struct {
	initialized   bool
	indeterminate bool
	lastPercent   int
}

// taskDialogProgressOps 描述本次需要向 TaskDialog 发送的增量进度条消息。
type taskDialogProgressOps struct {
	setMarqueeMode bool
	marqueeMode    bool
	startMarquee   bool
	setRange       bool
	setPos         bool
	pos            int
}

func (s *taskDialogProgressState) reset() {
	*s = taskDialogProgressState{}
}

func (s *taskDialogProgressState) plan(snap UISnapshot) taskDialogProgressOps {
	if snap.State != StateChecking && snap.State != StateDownloading && snap.State != StateInstalling {
		s.reset()
		return taskDialogProgressOps{}
	}

	if snap.Indeterminate {
		if s.initialized && s.indeterminate {
			return taskDialogProgressOps{}
		}
		s.initialized = true
		s.indeterminate = true
		s.lastPercent = -1
		return taskDialogProgressOps{
			setMarqueeMode: true,
			marqueeMode:    true,
			startMarquee:   true,
		}
	}

	pct := snap.ProgressPercent
	if pct < 0 {
		pct = 0
	} else if pct > 100 {
		pct = 100
	}

	if !s.initialized || s.indeterminate {
		s.initialized = true
		s.indeterminate = false
		s.lastPercent = pct
		return taskDialogProgressOps{
			setMarqueeMode: true,
			marqueeMode:    false,
			setRange:       true,
			setPos:         true,
			pos:            pct,
		}
	}

	if pct == s.lastPercent {
		return taskDialogProgressOps{}
	}
	s.lastPercent = pct
	return taskDialogProgressOps{
		setPos: true,
		pos:    pct,
	}
}
