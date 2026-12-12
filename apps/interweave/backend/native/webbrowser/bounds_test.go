package webbrowser

import "testing"

func TestComputeCenteredBounds(t *testing.T) {
	t.Run("regular parent insets by 40 DIP on all sides", func(t *testing.T) {
		got, positioned := ComputeCenteredBounds(
			Bounds{X: 100, Y: 50, Width: 1200, Height: 800},
			nil,
			DefaultPreviewInset,
			DefaultPreviewMinWidth,
			DefaultPreviewMinHeight,
		)
		if !positioned {
			t.Fatalf("expected positioned=true")
		}
		want := Bounds{X: 140, Y: 90, Width: 1120, Height: 720}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("small parent clamps to min size without exceeding parent", func(t *testing.T) {
		got, positioned := ComputeCenteredBounds(
			Bounds{X: 20, Y: 30, Width: 400, Height: 350},
			nil,
			DefaultPreviewInset,
			DefaultPreviewMinWidth,
			DefaultPreviewMinHeight,
		)
		if !positioned {
			t.Fatalf("expected positioned=true")
		}
		want := Bounds{X: 40, Y: 45, Width: 360, Height: 320}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("tiny parent smaller than min stays within parent", func(t *testing.T) {
		got, positioned := ComputeCenteredBounds(
			Bounds{X: 10, Y: 10, Width: 300, Height: 240},
			nil,
			DefaultPreviewInset,
			DefaultPreviewMinWidth,
			DefaultPreviewMinHeight,
		)
		if !positioned {
			t.Fatalf("expected positioned=true")
		}
		want := Bounds{X: 10, Y: 10, Width: 300, Height: 240}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("clamps inside work area when parent partially off-screen", func(t *testing.T) {
		workArea := Bounds{X: 0, Y: 25, Width: 1440, Height: 875}
		got, positioned := ComputeCenteredBounds(
			Bounds{X: 900, Y: 200, Width: 1000, Height: 700},
			&workArea,
			DefaultPreviewInset,
			DefaultPreviewMinWidth,
			DefaultPreviewMinHeight,
		)
		if !positioned {
			t.Fatalf("expected positioned=true")
		}
		// Centered X would be 940 with width 920 -> right edge 1860 > 1440, so clamped to 520.
		want := Bounds{X: 520, Y: 240, Width: 920, Height: 620}
		if got != want {
			t.Fatalf("got %+v, want %+v", got, want)
		}
	})

	t.Run("invalid parent returns unpositioned default", func(t *testing.T) {
		got, positioned := ComputeCenteredBounds(Bounds{}, nil, DefaultPreviewInset, DefaultPreviewMinWidth, DefaultPreviewMinHeight)
		if positioned {
			t.Fatalf("expected positioned=false")
		}
		if got.Width != DefaultPreviewWidth || got.Height != DefaultPreviewHeight {
			t.Fatalf("got %+v, want default %dx%d", got, DefaultPreviewWidth, DefaultPreviewHeight)
		}
	})
}
