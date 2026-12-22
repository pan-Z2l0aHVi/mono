package settings

import "testing"

func TestZoomBoundsForOS(t *testing.T) {
	t.Run("darwin and linux use 90..120 default 100", func(t *testing.T) {
		for _, goos := range []string{"darwin", "linux"} {
			minZ, maxZ, defZ := ZoomBoundsForOS(goos)
			if minZ != 90 || maxZ != 120 || defZ != 100 {
				t.Fatalf("ZoomBoundsForOS(%q) = (%d, %d, %d), want (90, 120, 100)", goos, minZ, maxZ, defZ)
			}
		}
	})

	t.Run("windows uses 100..120 default 100", func(t *testing.T) {
		minZ, maxZ, defZ := ZoomBoundsForOS("windows")
		if minZ != 100 || maxZ != 120 || defZ != 100 {
			t.Fatalf("ZoomBoundsForOS(windows) = (%d, %d, %d), want (100, 120, 100)", minZ, maxZ, defZ)
		}
	})
}
