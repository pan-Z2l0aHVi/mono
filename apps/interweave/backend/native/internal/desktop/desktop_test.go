package desktop

import "testing"

func TestDesktopsOf(t *testing.T) {
	cases := map[string][]string{
		"KDE":               {"KDE"},
		"kde:gnome":         {"KDE", "GNOME"},
		"ubuntu:GNOME":      {"UBUNTU", "GNOME"},
		"X-Cinnamon":        {"X-CINNAMON"},
		"":                  nil,
		"  GNOME  : XFCE  ": {"GNOME", "XFCE"},
	}
	for raw, want := range cases {
		got := DesktopsOf(raw)
		if len(got) != len(want) {
			t.Fatalf("DesktopsOf(%q) = %v, want %v", raw, got, want)
		}
		for index := range want {
			if got[index] != want[index] {
				t.Fatalf("DesktopsOf(%q) = %v, want %v", raw, got, want)
			}
		}
	}
}
