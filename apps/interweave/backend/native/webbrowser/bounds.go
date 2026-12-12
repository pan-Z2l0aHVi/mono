package webbrowser

const (
	// DefaultPreviewInset 主窗口四周内缩留白（40 DIP）。
	DefaultPreviewInset = 40
	// DefaultPreviewMinWidth 预览窗口保底最小宽度。
	DefaultPreviewMinWidth = 360
	// DefaultPreviewMinHeight 预览窗口保底最小高度。
	DefaultPreviewMinHeight = 320
	// DefaultPreviewWidth 无主窗口上下文时的默认宽度。
	DefaultPreviewWidth = 960
	// DefaultPreviewHeight 无主窗口上下文时的默认高度。
	DefaultPreviewHeight = 680
)

// ComputeCenteredBounds 按主窗口几何计算四周内缩 inset DIP 并居中的目标矩形；
// 若提供 workArea，则进一步将目标矩形夹紧在屏幕可用工作区内，避免跨屏裁切。
func ComputeCenteredBounds(parent Bounds, workArea *Bounds, inset, minW, minH int) (Bounds, bool) {
	if inset < 0 {
		inset = 0
	}
	if minW <= 0 {
		minW = DefaultPreviewMinWidth
	}
	if minH <= 0 {
		minH = DefaultPreviewMinHeight
	}
	if parent.Width <= 0 || parent.Height <= 0 {
		return Bounds{
			Width:  DefaultPreviewWidth,
			Height: DefaultPreviewHeight,
		}, false
	}

	w := clampPreviewEdge(parent.Width, inset, minW)
	h := clampPreviewEdge(parent.Height, inset, minH)
	x := parent.X + (parent.Width-w)/2
	y := parent.Y + (parent.Height-h)/2

	if workArea != nil && workArea.Width > 0 && workArea.Height > 0 {
		if w > workArea.Width {
			w = workArea.Width
		}
		if h > workArea.Height {
			h = workArea.Height
		}
		minX := workArea.X
		maxX := workArea.X + workArea.Width - w
		if x < minX {
			x = minX
		} else if x > maxX {
			x = maxX
		}
		minY := workArea.Y
		maxY := workArea.Y + workArea.Height - h
		if y < minY {
			y = minY
		} else if y > maxY {
			y = maxY
		}
	}

	return Bounds{
		X:      x,
		Y:      y,
		Width:  w,
		Height: h,
	}, true
}

func clampPreviewEdge(parentEdge, inset, minEdge int) int {
	insetEdge := parentEdge - 2*inset
	if insetEdge >= minEdge {
		return insetEdge
	}
	if parentEdge < minEdge {
		return parentEdge
	}
	return minEdge
}
